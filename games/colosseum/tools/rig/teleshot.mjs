// node teleshot.mjs --label=<name> [--bout=t2] [--want=2] [--shots=3] [--seconds=60] [--port=N]
// Photographs the ground attack telegraphs: starts a ladder bout (test hook),
// lets the bot fight, and captures the frame whenever at least --want
// telegraph fans are on the sand at once (both fighters winding up). Also
// reports the telegraph pool/program state so a re-link would show.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const label = arg("label", "teleshot"), bout = arg("bout", "t2"), want = +arg("want", 2), shots = +arg("shots", 3);
const seconds = +arg("seconds", 60), port = +arg("port", 9333);
const dir = path.join(HERE, "shots", label); fs.mkdirSync(dir, { recursive: true });
const p = await page(port);
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
await p.eval("__FFG3D__.__test.menu('none')");
await p.eval(`__FFG3D__.__test.startMatch(${JSON.stringify(bout)})`);
await p.eval("__BOT__.start()");
const PROBE = `(() => { const v = __FFG3D__.vfx, m = __FFG3D__.match; const T = v._tele ? [...v._tele.entries()] : [];
  return { state: m ? m.state : null, live: T.map(([id, t]) => ({ id: String(id), state: t.state, color: '#' + t.m.material.uniforms.uColor.value.getHexString(), reach: +t.m.material.uniforms.uReach.value.toFixed(2), sameMat: false })),
    distinctMats: new Set(T.map(([, t]) => t.m.material.uuid)).size, pool: v._telePool ? v._telePool.length : 0,
    teleProgs: __FFG3D__.renderer.info.programs.filter((q) => q.name === 'telegraph').map((q) => q.id + 'x' + q.usedTimes) }; })()`;
const got = []; const t0 = Date.now();
while (got.length < shots && (Date.now() - t0) / 1000 < seconds) {
  const s = await p.eval(PROBE);
  if (s.state === "fight" && s.live.filter((x) => x.state !== "fade").length >= want) {
    const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80 });
    const f = path.join(dir, `tele_${got.length}.jpg`);
    fs.writeFileSync(f, Buffer.from(r.data, "base64"));
    got.push({ file: f, ...s });
    await sleep(900);
  } else await sleep(30);
}
await p.eval("__BOT__.stop()");
console.log(JSON.stringify({ label, captured: got.length, got }, null, 1));
p.close(); process.exit(0);
