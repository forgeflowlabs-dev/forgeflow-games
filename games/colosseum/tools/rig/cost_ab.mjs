// node cost_ab.mjs [--port=9334] [--n=8] [--ms=2000]
// Interleaved A/B GPU cost of a few layers on the CURRENT frame (run after
// stands_cost.mjs has paused a duel, or any frozen scene). For each layer:
// n rounds of (shown, hidden), each a window of GPU timer samples; reports
// the median of the per-round differences, which a background spike on the
// shared chip moves far less than one long A then one long B. Read-only.
import { page, sleep, stats } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), n = +arg("n", 8), ms = +arg("ms", 2000);
const p = await page(port);
const C = "__FFG3D__.colosseum";
const L = [
  ["crowd", "__FFG3D__.crowd.group.visible"],
  ["dressing", `${C}.dressing.group.visible`],
  ["gates", "__FFG3D__.gates.group.visible"],
];
const win = async () => {
  const t0 = await p.eval("performance.now()");
  await sleep(ms);
  const g = await p.eval(`__AUD__.gpu.filter(x=>x[0]>=${t0}).map(x=>x[1])`);
  return (stats(g) || {}).median;
};
for (const [name, prop] of L) {
  const d = [];
  for (let i = 0; i < n; i++) {
    await p.eval(`${prop}=true`); await sleep(300); const a = await win();
    await p.eval(`${prop}=false`); await sleep(300); const b = await win();
    await p.eval(`${prop}=true`);
    if (a != null && b != null) d.push(+(a - b).toFixed(2));
  }
  const s = [...d].sort((x, y) => x - y);
  console.log(`${name.padEnd(9)} cost median ${s[Math.floor(s.length / 2)]} ms  rounds ${JSON.stringify(d)}`);
}
p.close();
process.exit(0);
