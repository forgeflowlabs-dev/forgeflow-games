// node swings.mjs runs/<label>_play.json [--window=260] [--hitch=100]
// P4 check from a play run: shader program links against swings, and every
// frame over --hitch ms that ends within --window ms after a swing.
// Swings are the sim's own "swing" events (recorder hooks combat.emit); links
// come from the recorder's linkProgram wrapper (R.links), so a program that is
// destroyed and re-linked between two samples is still counted.
import fs from "node:fs";
const f = process.argv[2];
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? +a.slice(k.length + 3) : d; };
const win = arg("window", 260), hitch = arg("hitch", 100);
const J = JSON.parse(fs.readFileSync(f, "utf8"));
const S = J.snap || J;
const swings = (S.ev || []).filter((e) => e[1] === "sim" && e[2] === "swing").map((e) => e[0]);
const links = S.links || null;
const fight = ((S.ev || []).find((e) => e[1] === "match" && e[2] === "fight") || [null])[0];
const verdict = ((S.ev || []).find((e) => e[1] === "match" && e[2] === "verdict") || [null])[0];
const raf = S.raf;
const slow = [];
for (let i = 1; i < raf.length; i++) {
  const d = raf[i] - raf[i - 1];
  if (d <= hitch) continue;
  const s = swings.find((t) => raf[i] >= t && raf[i] - t <= win);
  if (s !== undefined) slow.push({ frameEnd: +(raf[i] / 1000).toFixed(2), ms: +d.toFixed(1), afterSwingMs: +(raf[i] - s).toFixed(0) });
}
const first = swings.length ? swings[0] : null;
console.log(JSON.stringify({
  file: f, swings: swings.length, fightStart: fight && +(fight / 1000).toFixed(2), verdict: verdict && +(verdict / 1000).toFixed(2),
  firstSwing: first && +(first / 1000).toFixed(2),
  linksTotalInRun: links ? links.length : "n/a (recorder without link hook)",
  linksDuringFight: links && fight ? links.filter((t) => t >= fight && (!verdict || t <= verdict)).length : null,
  linksAfterFirstSwing: links && first !== null ? links.filter((t) => t > first + 1 && (!verdict || t <= verdict)).length : null,
  linkTimesAfterFirstSwing: links && first !== null ? links.filter((t) => t > first + 1 && (!verdict || t <= verdict)).map((t) => +(t / 1000).toFixed(2)) : null,
  framesOverHitchWithinWindowOfSwing: slow,
}, null, 1));
