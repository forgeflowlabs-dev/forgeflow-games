// node sand_tune.mjs --label=<dir> [--gain=1 --sat=1 --detail=0.55] [--tods=morning,midday,afternoon,dusk] [--port=9333]
// PD-04 tuning helper: on the title scene (no bout), hides the menu, holds a
// low fight-like camera, sets the sand material's live uniforms and, for each
// preset, runs look.mjs and prints the sunlit / wall-shaded sand numbers
// against spec 3.7 (sunlit hue 32-44, sat 0.22-0.38, value 0.78-0.88).
import path from "node:path";
import { execFileSync } from "node:child_process";
import { page, sleep, HERE } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const label = arg("label", "sand_tune"), port = +arg("port", 9333);
const tods = String(arg("tods", "morning,midday,afternoon,dusk")).split(",");
const set = {};
for (const [k, u] of [["gain", "uSandGain"], ["sat", "uSandSat"], ["detail", "uDetail"]]) if (arg(k) !== null) set[u] = +arg(k);
const cam = String(arg("cam", "0.6,0.16,26")).split(",").map(Number);

const p = await page(port);
await p.eval(`(() => { const G = __FFG3D__; G.__test.menu('none'); const u = G.colosseum.parts.sand.material.userData.uniforms; const s = ${JSON.stringify(set)}; for (const k in s) u[k].value = s[k]; G.__test.setCamera(${cam.join(",")}); return true; })()`);
for (const tod of tods) {
  await p.eval(`__FFG3D__.__test.setTimeOfDay(${JSON.stringify(tod)})`);
  await sleep(1200);
  const txt = execFileSync("node", [path.join(HERE, "look.mjs"), `--label=${label}`, `--tag=${tod}`, `--port=${port}`, "--json"], { encoding: "utf8" });
  const L = JSON.parse(txt), R = L.regions || L;
  const f = (r) => (r ? `hue ${r.hue} sat ${r.sat} val ${r.val} (n ${r.n})` : "—");
  console.log(`${tod.padEnd(10)} SUN  ${f(R.sand_sun)}\n${"".padEnd(10)} SHADE ${f(R.sand_shade)}`);
}
p.close();
process.exit(0);
