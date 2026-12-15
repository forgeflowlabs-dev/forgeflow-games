// v71 fixer: the player's shield arm through his blows. Samples, every frame (rAF), the player's
// _shieldArmHold state (guard pose recorded? hold weight) and the shield's place in his body frame
// (lateral = to his left +, forward = toward his facing +), plus the centre distance to the foe.
//   node fix71_shield.mjs --port=9334 start [--bout=t2] [--kit=1]   start the bout (scutum kit), install the sampler
//   node fix71_shield.mjs --port=9334 dump  [--out=file.json]         print a summary of striking frames
import fs from "node:fs";
import { page } from "./cdp.mjs";
const argv = process.argv.slice(2);
const arg = (k, d) => { const a = argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const p = await page(+arg("port", 9334));
const cmd = argv.find((x) => !x.startsWith("--"));
if (cmd === "start") {
  const kit = arg("kit", "1") === "1";
  const r = await p.eval(`(async () => { const G = __FFG3D__, t = G.__test;
    ${kit ? `G.inventory.gold = 5000; for (const a of ["galea","manica","ocreae","lorica"]) t.buy("armour", a); t.buy("shield","scutum");
    t.equipItem("shield","scutum"); t.equipItem("helmet","galea"); t.equipItem("arm","manica"); t.equipItem("legs","ocreae"); t.equipItem("torso","lorica");` : ""}
    t.endMatch(); await t.startMatch(${JSON.stringify(arg("bout", "t2"))}); t.menu('none');
    window.__SH__ = []; const V = new G.camera.position.constructor();
    const loop = () => { const m = G.match, b = G.bout; if (!m || !b) return requestAnimationFrame(loop);
      const rec = b.actors.get('player'), a = rec && rec.actor; const f = m.player;
      if (a && f && m.state === 'fight') {
        const foe = m.combat.hostilesTo(f.team)[0];
        const sh = a.kit && a.kit.shield && a.kit.shield.holder;
        let lat = null, fwd = null, h = null;
        if (sh) { sh.getWorldPosition(V); const dx = V.x - a.root.position.x, dz = V.z - a.root.position.z, fc = a.visualFacing ?? f.facing;
          fwd = dx * Math.sin(fc) + dz * Math.cos(fc); lat = dx * Math.cos(fc) - dz * Math.sin(fc); h = V.y;
          // toward the foe instead of his facing
          if (foe) { const ang = Math.atan2(foe.x - f.x, foe.z - f.z); window.__lastFoeA = ang; }
        }
        let tf = null; if (foe && sh) { const ang = Math.atan2(foe.x - f.x, foe.z - f.z), dx = V.x - a.root.position.x, dz = V.z - a.root.position.z; tf = [dx * Math.sin(ang) + dz * Math.cos(ang), dx * Math.cos(ang) - dz * Math.sin(ang)]; }
        // the board's face: its thinnest axis (mesh bbox), in the world, against the line to the foe (cos: 1 = square to him)
        let face = null;
        if (sh && foe) { let mesh = a.__fm; if (mesh === undefined) { mesh = null; sh.traverse((o) => { if (!mesh && o.isMesh && o.geometry) mesh = o; }); a.__fm = mesh; }
          if (mesh) { const g = mesh.geometry; if (!g.boundingBox) g.computeBoundingBox(); const bb = g.boundingBox, ex = [bb.max.x-bb.min.x, bb.max.y-bb.min.y, bb.max.z-bb.min.z], k = ex.indexOf(Math.min(...ex));
            const n = new G.camera.position.constructor(k===0?1:0, k===1?1:0, k===2?1:0).transformDirection(mesh.matrixWorld);
            const ang = Math.atan2(foe.x - f.x, foe.z - f.z), hx = Math.sin(ang), hz = Math.cos(ang), nh = Math.hypot(n.x, n.z) || 1;
            face = Math.abs((n.x * hx + n.z * hz) / nh); } }
        const o = a._ovr;
        __SH__.push([+m.combat.time.toFixed(2), f.phase, o ? o.kind + ':' + (o.name || '') : '', a._shGuardOK ? 1 : 0, +(a._shHoldW || 0).toFixed(2), fwd === null ? null : +fwd.toFixed(2), lat === null ? null : +lat.toFixed(2), tf && +tf[0].toFixed(2), tf && +tf[1].toFixed(2), foe ? +Math.hypot(foe.x - f.x, foe.z - f.z).toFixed(2) : null, a._ccLog, face === null ? null : +face.toFixed(2), +Math.hypot(a._vx||0, a._vz||0).toFixed(2), f.blocking ? 1 : 0, foe ? Math.round(Math.atan2(Math.sin((a.visualFacing ?? f.facing) - Math.atan2(foe.x - f.x, foe.z - f.z)), Math.cos((a.visualFacing ?? f.facing) - Math.atan2(foe.x - f.x, foe.z - f.z))) * 57.3) : null]);
        if (__SH__.length > 20000) __SH__.splice(0, 5000);
      }
      requestAnimationFrame(loop); };
    requestAnimationFrame(loop); return t.inv().equipped; })()`);
  console.log(JSON.stringify(r));
} else {
  const rows = await p.eval("window.__SH__ || []");
  const strike = rows.filter((r) => r[1] === "windup" || r[1] === "active" || r[1] === "recover");
  const guardOK = rows.filter((r) => r[3]).length;
  const q = (arr, k) => { const s = arr.filter((x) => x != null).sort((a, b) => a - b); return s.length ? +s[Math.floor(k * (s.length - 1))].toFixed(2) : null; };
  const toFoeF = strike.map((r) => r[7]), toFoeL = strike.map((r) => r[8]);
  const idle = rows.filter((r) => r[1] === "idle" || r[1] === "block");
  const sum = { frames: rows.length, guardRecordedFrames: guardOK, firstGuardAt: (rows.find((r) => r[3]) || [null])[0],
    striking: strike.length, holdW_med: q(strike.map((r) => r[4]), 0.5),
    shield_toward_foe_striking: { p10: q(toFoeF, 0.1), med: q(toFoeF, 0.5), p90: q(toFoeF, 0.9) },
    shield_side_striking: { p10: q(toFoeL, 0.1), med: q(toFoeL, 0.5), p90: q(toFoeL, 0.9) },
    shield_toward_foe_idle: { p10: q(idle.map((r) => r[7]), 0.1), med: q(idle.map((r) => r[7]), 0.5) },
    shield_side_idle: { med: q(idle.map((r) => r[8]), 0.5) },
    dist_med: q(rows.map((r) => r[9]), 0.5),
    // |cos| of the board's face against the line to the foe (1 = square to him, 0 = edge on), by what he is doing
    face_striking: { p10: q(strike.map((r) => r[11]), 0.1), med: q(strike.map((r) => r[11]), 0.5) },
    face_blocking: { p10: q(rows.filter((r) => r[13]).map((r) => r[11]), 0.1), med: q(rows.filter((r) => r[13]).map((r) => r[11]), 0.5), n: rows.filter((r) => r[13]).length },
    face_standing: { p10: q(rows.filter((r) => r[1] === 'idle' && !r[13] && r[12] < 0.25 && r[9] < 2.5).map((r) => r[11]), 0.1), med: q(rows.filter((r) => r[1] === 'idle' && !r[13] && r[12] < 0.25 && r[9] < 2.5).map((r) => r[11]), 0.5) },
    face_walking_close: { med: q(rows.filter((r) => r[1] === 'idle' && r[12] >= 0.25 && r[9] < 2.5).map((r) => r[11]), 0.5) } };
  console.log(JSON.stringify(sum, null, 1));
  if (arg("out", null)) fs.writeFileSync(arg("out"), JSON.stringify({ sum, rows }, null, 0));
}
process.exit(0);
