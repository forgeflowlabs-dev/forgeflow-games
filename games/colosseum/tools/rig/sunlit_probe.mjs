// node sunlit_probe.mjs [--az=<rad> --el=<rad>]
// PD-02 rule probe (presentation spec 3.1): for every preset in
// ARENA.timeOfDay, the centre circle of the sand (r < 15 m) must be 100 % in
// direct sun and 8-25 % of the playable sand must be in wall shadow, so the
// hard diagonal is in the picture. Pure geometry through sky.js sunlitAt();
// no browser. Exits 1 if any preset breaks the rule.
// --az/--el evaluate one candidate sun instead (for tuning).
import { ARENA } from "../../runtime/data/arena_spec.js";
import { sunlitAt } from "../../runtime/view/sky.js";

const arg = (k) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? +a.slice(k.length + 3) : null; };

function measure(p) {
  const A = ARENA.playable.a, B = ARENA.playable.b, step = 0.5;
  let n = 0, lit = 0, cn = 0, clit = 0;
  for (let x = -A; x <= A; x += step) for (let z = -B; z <= B; z += step) {
    if ((x * x) / (A * A) + (z * z) / (B * B) > 1) continue;
    const s = sunlitAt(x, z, p);
    n++; if (s) lit++;
    if (x * x + z * z < 15 * 15) { cn++; if (s) clit++; }
  }
  return { sandLit: lit / n, sandShade: 1 - lit / n, centreLit: clit / cn };
}

const presets = arg("az") != null ? { candidate: { azimuth: arg("az"), elevation: arg("el") } } : ARENA.timeOfDay;
let fails = 0;
for (const [k, p] of Object.entries(presets)) {
  const m = measure(p);
  const ok = m.centreLit >= 0.9999 && m.sandShade >= 0.08 && m.sandShade <= 0.25;
  if (!ok) fails++;
  console.log(`${k.padEnd(10)} az ${p.azimuth.toFixed(2).padStart(5)} el ${p.elevation.toFixed(2)}  sand lit ${(m.sandLit * 100).toFixed(1).padStart(5)} %  shaded ${(m.sandShade * 100).toFixed(1).padStart(5)} %  centre lit ${(m.centreLit * 100).toFixed(1).padStart(5)} %  ${ok ? "PASS" : "FAIL"}`);
}
console.log(fails ? `SUNLIT PROBE: FAIL (${fails} preset(s) break the rule)` : "SUNLIT PROBE: PASS");
process.exit(fails ? 1 : 0);
