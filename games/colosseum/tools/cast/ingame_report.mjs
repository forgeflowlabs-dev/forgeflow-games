// node tools/cast/ingame_report.mjs  — reads tools/cast/ingame.json (written by ingame.mjs) and prints
// each acceptance line with its worst case. Offline; changes nothing.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const J = JSON.parse(fs.readFileSync(path.join(HERE, "ingame.json"), "utf8"));
const out = [];
const line = (ok, name, detail) => { out.push({ ok, name, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}: ${detail}`); };
const mn = (a) => Math.min(...a), mx = (a) => Math.max(...a);

// ---- attacks
if (J.attacks) {
  const rows = []; for (const [id, r] of Object.entries(J.attacks)) for (const a of r.rows) rows.push({ id, cls: r.cls, ...a });
  const good = rows.filter((r) => !r.error);
  const errs = rows.filter((r) => r.error);
  line(!errs.length, "every attack accepted and measured", `${good.length} blows over ${Object.keys(J.attacks).length} fighters${errs.length ? "; errors: " + errs.map((e) => `${e.id} ${e.dir} ${e.error}`).join(" | ") : ""}`);
  const tr = good.map((r) => r.hand_fwd_travel_m), wt = good.reduce((a, b) => (a.hand_fwd_travel_m < b.hand_fwd_travel_m ? a : b));
  line(mn(tr) >= 0.6, "weapon hand forward travel >= 0.6 m", `min ${mn(tr)} m (${wt.id} ${wt.dir} ${wt.clip}), max ${mx(tr)} m`);
  const outC = good.filter((r) => !r.in_cone);
  const wb = good.reduce((a, b) => (Math.abs(a.dmg.tip_bearing_deg) / a.cone_half_deg > Math.abs(b.dmg.tip_bearing_deg) / b.cone_half_deg ? a : b));
  line(!outC.length, "blade inside the sim hit cone on the damage tick", `${good.length - outC.length}/${good.length}; widest ${wb.dmg.tip_bearing_deg} deg of +-${wb.cone_half_deg} (${wb.id} ${wb.dir} ${wb.clip})${outC.length ? "; OUT: " + outC.map((r) => `${r.id} ${r.dir} ${r.dmg && r.dmg.tip_bearing_deg}`).join(", ") : ""}`);
  const te = good.map((r) => Math.abs(r.clip_time_error_s || 0));
  line(mx(te) <= 0.02, "clip is at its damage frame on the sim damage tick", `max error ${mx(te)} s`);
  const rates = good.map((r) => r.rate);
  const fast = good.filter((r) => r.rate > 1.5 + 1e-6);
  line(!fast.length, "playback speed <= 1.5x", `range ${mn(rates)}-${mx(rates)}x; ${good.filter((r) => r.start > 0.02).length} blows start part-way into the lead-in`);
  const fb = good.filter((r) => r.feet.in_band_pct < 95);
  line(!fb.length, "attacks: lowest foot in -0.03..+0.05 m in >= 95 % of samples", fb.length ? fb.map((r) => `${r.id} ${r.dir} ${r.clip} ${r.feet.in_band_pct}% [${r.feet.min},${r.feet.max}]`).join(" | ") : `worst ${mn(good.map((r) => r.feet.in_band_pct))} %; lowest sole ${mn(good.map((r) => r.feet.min))} m`);
  const sl = good.filter((r) => r.slide && r.slide.steps).map((r) => ({ r, m: r.slide.max_m }));
  const over = sl.filter((x) => x.m > 0.10);
  { const rs = good.filter((r) => r.resteps); console.log(`INFO  attacks: re-plant steps taken by the driver (foot lifted and put down because the sim lunge outran the clip's step): ${rs.reduce((n, r) => n + r.resteps, 0)} over ${rs.length} of ${good.length} blows`); }
  line(!over.length, "attacks: planted-foot slide < 0.10 m", sl.length ? `max ${mx(sl.map((x) => x.m))} m; over: ${over.length ? over.map((x) => `${x.r.id} ${x.r.dir} ${x.r.clip} ${x.m}`).join(" | ") : "none"}` : "no plants");
  console.log("\n  per class and direction (clip, speed, start offset, hand travel, tip bearing):");
  const seen = new Set();
  for (const r of good) { const k = `${r.cls}|${r.dir}`; if (seen.has(k)) continue; seen.add(k); console.log(`    ${r.cls.padEnd(16)} ${r.dir.padEnd(7)} ${String(r.clip).padEnd(22)} ${String(r.rate).padEnd(5)}x  start ${String(r.start).padEnd(5)}  travel ${String(r.hand_fwd_travel_m).padEnd(5)}  bearing ${String(r.dmg.tip_bearing_deg).padEnd(6)} of +-${r.cone_half_deg}`); }
  console.log("");
}

// ---- locomotion
if (J.loco) {
  const rows = []; for (const [id, r] of Object.entries(J.loco)) for (const [m, v] of Object.entries(r.modes)) rows.push({ id, m, ...v });
  const ground = rows.filter((r) => r.m !== "run");
  const fb = ground.filter((r) => r.feet.in_band_pct < 95);
  line(!fb.length, "guard / walk / strafes / back-step: lowest foot in band >= 95 %", fb.length ? fb.map((r) => `${r.id} ${r.m} ${r.feet.in_band_pct}%`).join(" | ") : `worst ${mn(ground.map((r) => r.feet.in_band_pct))} %, range [${mn(ground.map((r) => r.feet.min))}, ${mx(ground.map((r) => r.feet.max))}] m`);
  const run = rows.filter((r) => r.m === "run");
  line(run.every((r) => r.feet.in_band_pct >= 95), "run: lowest foot in band >= 95 %", `${run.map((r) => `${r.id} ${r.feet.in_band_pct}% max ${r.feet.max}`).join(" | ")}  (a run has a flight phase: both feet are off the ground)`);
  const sl = rows.filter((r) => r.slide && r.slide.steps);
  const over = sl.filter((r) => r.slide.max_m > 0.10);
  line(!over.length, "planted-foot slide < 0.10 m per step at the sim speeds", `max ${mx(sl.map((r) => r.slide.max_m))} m, median of medians ${sl.map((r) => r.slide.median_m).sort((a, b) => a - b)[Math.floor(sl.length / 2)]} m${over.length ? "; over: " + over.map((r) => `${r.id} ${r.m} ${r.slide.max_m}`).join(" | ") : ""}`);
  const rates = sl.map((r) => r.clip_rate);
  console.log(`  clip rates at the sim speeds: ${mn(rates)}-${mx(rates)}x`);
  const g = rows.map((r) => r.grip_to_palm_joint_centre_max_m).filter((x) => x != null), gv = rows.map((r) => r.grip_max_m).filter((x) => x != null);
  line(mx(g) < 0.04, "grip: weapon grip to palm centre (joint-defined) < 0.04 m", `max ${mx(g)} m; to the centroid of the hand-skinned vertices ${mn(gv)}-${mx(gv)} m; fingertip to grip axis <= ${mx(rows.map((r) => r.finger_to_grip_axis_max_m).filter((x) => x != null))} m`);
  const sw = rows.map((r) => r.shield_swim_m).filter((x) => x != null);
  line(mx(sw) < 0.005, "shield does not swim on the forearm", `max change of shield-to-forearm distance ${mx(sw)} m`);
  const bd = rows.map((r) => r.min_bind_dist_deg);
  line(mn(bd) > 12, "never the bind pose (mean joint angle from the T-pose)", `min ${mn(bd)} deg over locomotion`);
}

// ---- deaths
if (J.death) {
  const rows = []; for (const [id, r] of Object.entries(J.death)) for (const d of r.runs) rows.push({ id, ...d });
  const bad = rows.filter((r) => typeof r.head_under_0_5_at_s !== "number" || r.head_under_0_5_at_s > 2.5);
  line(!bad.length, "death: head under 0.5 m within 2.5 s of the kill and staying", bad.length ? bad.map((r) => `${r.id} ${r.from} ${r.clip}: ${r.head_under_0_5_at_s} (end ${r.head_end_m} m)`).join(" | ") : `latest ${mx(rows.map((r) => r.head_under_0_5_at_s))} s`);
  const sunk = rows.filter((r) => r.lowest_vertex_m < -0.05);
  line(!sunk.length, "death: nothing more than 0.05 m under the sand", `lowest vertex ${mn(rows.map((r) => r.lowest_vertex_m))} m${sunk.length ? "; sunk: " + sunk.map((r) => `${r.id} ${r.clip} ${r.lowest_vertex_m}`).join(" | ") : ""}`);
  const fl = rows.filter((r) => r.p5_m > 0.05);
  line(!fl.length, "death: body rests on the sand (5th-percentile vertex within 0.05 m of it)", fl.length ? fl.map((r) => `${r.id} ${r.clip} p5 ${r.p5_m} lift ${r.lift_m}`).join(" | ") : `highest p5 ${mx(rows.map((r) => r.p5_m))} m`);
  const hl = rows.filter((r) => r.helmet_low_m != null);
  if (hl.length) line(hl.every((r) => r.helmet_low_m >= -0.02), "death: fallen helmet lies on the sand", `lowest ${mn(hl.map((r) => r.helmet_low_m))} m, highest ${mx(hl.map((r) => r.helmet_low_m))} m`);
}

if (J.reactions) {
  const rs = Object.values(J.reactions);
  line(rs.every((r) => !r.hit_during_own_swing.swing_replaced_by_flinch), "a hit during his own swing does not replace the swing", `${rs.length} bodies`);
  const dd = rs.every((r) => /step_left/.test(r.dodge.left) && /step_right/.test(r.dodge.right) && /step_back/.test(r.dodge.back) && /step_in/.test(r.dodge.in));
  line(dd, "dodge plays the quick-step of its direction", JSON.stringify(rs[0].dodge));
  const bd = [];
  for (const r of rs) { bd.push(r.block.min_bind_dist_deg, r.parry.min_bind_dist_deg); for (const h of Object.values(r.hits)) bd.push(h.min_bind_dist_deg); }
  line(mn(bd) > 12, "never the bind pose in blocks, parries, hit reactions", `min ${mn(bd)} deg`);
}
console.log(`\n${out.filter((o) => o.ok).length} pass, ${out.filter((o) => !o.ok).length} fail`);
console.log("cast:", JSON.stringify(J.cast));
console.log("page errors / warnings during the run:", (J.page_errors || []).length ? J.page_errors : "none");
