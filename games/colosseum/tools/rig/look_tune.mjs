// node look_tune.mjs --label=<dir> --tod=<preset key> [--set='{"sun":"0xffe0b0",...}'] [--port=9333]
// Preset tuning bench (PD-02). On the title screen with the menu hidden and the
// camera parked (no motion, so every probe patch is kept), applies a preset —
// optionally with fields overridden — exactly as boot.js applies a time of day
// (setTimeOfDay, exposure, environment re-bake), then measures two fixed views
// with look.mjs: looking toward the sun (wall-shaded sand + podium in shade)
// and away from it (sunlit sand + podium in sun). Nothing persists: reload
// the page to return to the shipped state.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const label = arg("label", "tune"), tod = arg("tod", "afternoon"), port = +arg("port", 9333);
const set = arg("set", "{}");
const p = await page(port);
const az = await p.eval(`(async () => {
  const G = __FFG3D__;
  if (G.match) G.__test.endMatch();
  G.__test.menu('none');
  const { ARENA } = await import('/games/colosseum/runtime/data/arena_spec.js');
  const o = JSON.parse(${JSON.stringify(set)});
  for (const k in o) if (typeof o[k] === 'string' && o[k].startsWith('0x')) o[k] = parseInt(o[k], 16);
  const pr = { ...ARENA.timeOfDay[${JSON.stringify(tod)}], ...o };
  G.sky.setTimeOfDay(pr);
  G.renderer.toneMappingExposure = G.sky.exposure();
  G.sky.bakeEnvironment(G.renderer);
  G.crowd.group.traverse((m) => { if (m.material && m.material.isMeshBasicMaterial) m.material.color.setScalar(pr.crowdDim ?? 1); });
  return pr.azimuth;
})()`);
for (const [name, th] of [["toward_sun", az + Math.PI], ["away_from_sun", az]]) {
  await p.eval(`__FFG3D__.__test.setCamera(${th}, 0.16, 16)`);
  await sleep(700);
  const out = execFileSync("node", [path.join(HERE, "look.mjs"), `--label=${label}`, `--tag=${tod}_${name}`, `--port=${port}`], { encoding: "utf8" });
  process.stdout.write(out.split("\n").filter((l) => !/^\s+(budget|gpu|res|post|heights|cam|state):/.test(l)).join("\n"));
}
p.close();
process.exit(0);
