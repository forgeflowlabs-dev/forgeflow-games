// Critic-2 lane: during a running joust, take a screenshot burst when the riders are within --gap m
// of each other on a charge (both approaching), for --passes passes. Real J holds are played by fin_joust.mjs.
// node own2_joustshot.mjs --port=9335 --dir=shots/own2/fresh/j1_hit --passes=3 --gap=9
import fs from "node:fs"; import path from "node:path"; import { page, sleep } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const p = await page(+arg("port", 9335)); const dir = arg("dir", "shots/own2/fresh/j1_hit"); fs.mkdirSync(dir, { recursive: true });
let n = 0, pass = -1, got = 0; const meta = [];
for (let i = 0; i < 20000 && got < +arg("passes", 3); i++) {
  const s = await p.eval(`(() => { const m = __FFG3D__.match; if (!m || !m.joust) return null; const j = m.joust; return { st: m.state, js: j.state, pass: j.pass, gap: Math.abs(j.riders.player.x - j.riders.opponent.x), lance: j.riders.player.couched ?? j.riders.player.lance ?? null }; })()`);
  if (!s) { await sleep(50); continue; }
  if (s.st !== "fight" && pass >= 0) break;
  if (s.js === "charge" && s.gap < +arg("gap", 9) && s.pass !== pass) {
    pass = s.pass; got++;
    for (let k = 0; k < 14; k++) {
      const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 75 });
      const name = `p${s.pass}_${String(k).padStart(2, "0")}.jpg`; fs.writeFileSync(path.join(dir, name), Buffer.from(r.data, "base64"));
      const g = await p.eval(`(() => { const j = __FFG3D__.match.joust; return +Math.abs(j.riders.player.x - j.riders.opponent.x).toFixed(2); })()`);
      meta.push({ name, gap: g });
    }
  }
  await sleep(15);
}
fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(meta));
console.log(JSON.stringify(meta)); p.close(); process.exit(0);
