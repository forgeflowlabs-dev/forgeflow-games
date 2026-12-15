// Finish-3 lane: the critic's repro of the fallen rider. j1 by the hook; in the charge the opponent rider is
// unhorsed in the sim state the view reads (mounted=false, alive=false - what sim/joust.js sets on an unhorse);
// 2 s later startMatch(next). Lists every scene root whose name is a joust rider id, with visibility, and shots.
// node fin3_unhorse.mjs --port=9334 --next=t2 --dir=shots/finish3/unhorse
import fs from "node:fs"; import path from "node:path"; import { page, sleep } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const p = await page(+arg("port", 9334)); const dir = arg("dir", "shots/finish3/unhorse"); fs.mkdirSync(dir, { recursive: true });
const shot = async (n) => { const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 72 }); fs.writeFileSync(path.join(dir, n), Buffer.from(r.data, "base64")); };
const roots = `(() => { const out = []; for (const o of __FFG3D__.scene.children) { if (/^(player|opponent)(_mount)?$/.test(o.name)) { const w = o.position; out.push({ name: o.name, vis: o.visible, x: +w.x.toFixed(2), z: +w.z.toFixed(2) }); } } return out; })()`;
await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch('j1'), 1)`);
for (let i = 0; i < 400; i++) { const s = await p.eval(`(() => { const m = __FFG3D__.match; return m && m.joust ? m.joust.state : null })()`); if (s === "charge") break; await sleep(100); }
await sleep(1500);
await p.eval(`(() => { const o = __FFG3D__.match.joust.riders.opponent; o.mounted = false; o.alive = false; o.phase = 'dead'; return 1; })()`);
await sleep(2000);
const during = await p.eval(roots); await shot("a_unhorsed_in_joust.jpg");
await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch(${JSON.stringify(arg("next", "t2"))}), 1)`);
await sleep(4000); const after4 = await p.eval(roots); await shot("b_next_bout_4s.jpg");
await sleep(8000); const after12 = await p.eval(roots); await shot("c_next_bout_12s.jpg");
const fighters = await p.eval(`[...__FFG3D__.bout.actors.keys()]`);
const res = { during, after4, after12, fighters };
fs.writeFileSync(path.join(dir, "roots.json"), JSON.stringify(res, null, 1)); console.log(JSON.stringify(res));
p.close(); process.exit(0);
