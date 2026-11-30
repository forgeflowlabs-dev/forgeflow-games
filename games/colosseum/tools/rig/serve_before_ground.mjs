// node serve_before_ground.mjs [--port=9333] [--seconds=120]
// A/B harness for the grounding lane (PD-03 / PD-04). While it runs, the rig
// Chrome's requests for the two files this lane's change runs through are
// answered with their BEFORE versions, so `node boot.mjs ...` started in
// parallel loads today's build with exactly this lane's changes taken out and
// everything else (other lanes' uncommitted work included) as it is:
//   runtime/view/sand.js -> `git show HEAD:...` (read-only git; this lane is
//                           the only one that touched it)
//   runtime/boot.js      -> the working tree with this lane's lines reverted
//                           (no Grounding import/construction/update, the
//                           integrated budget back to a 1024 dynamic map with
//                           the 1-tap filter, no anisotropy option)
// sky.js is served as it is: its additions (setStaticShadow, refreshShadow,
// needsUpdate flags) are inert while nothing turns the static map on.
// Interception ends when this script exits. Nothing on disk changes.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { page, sleep } from "./cdp.mjs";
import { HERE } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9333), seconds = +arg("seconds", 120);
const GAME = path.resolve(HERE, "..", "..");
const head = (rel) => execFileSync("git", ["-C", GAME, "show", `HEAD:./${rel}`], { encoding: "utf8", maxBuffer: 1 << 26 });

let boot = fs.readFileSync(path.join(GAME, "runtime/boot.js"), "utf8");
const cut = (from, to, label) => {
  if (!boot.includes(from)) throw new Error(`boot.js: '${label}' not found — the AFTER build changed; update serve_before_ground.mjs`);
  boot = boot.replace(from, to);
};
cut('import { Grounding } from "./view/ground_shadow.js";\n', "", "import");
{
  const re = /\n {4}\/\/ PD-03: the 2048 sun map is STATIC[^\n]*\n[^\n]*\n {4}return \{ \.\.\.base, name: "integrated"[^\n]*/;
  if (!re.test(boot)) throw new Error("boot.js: integrated budget block not found; update serve_before_ground.mjs");
  boot = boot.replace(re, '\n    return { ...base, name: "integrated", dprCap: 1.0, samples: 0, fxaa: true, bloom: "lite", shadow: "medium", shadowType: THREE.BasicShadowMap };');
}
cut("  aniso: BUDGET.aniso || 8,\n", "", "aniso");
const g0 = boot.indexOf("// PD-03/04 grounding:");
const g1 = boot.indexOf("getShowcase: () => actors });", g0);
if (g0 < 0 || g1 < 0) throw new Error("boot.js: grounding construction not found");
boot = boot.slice(0, g0) + boot.slice(g1 + "getShowcase: () => actors });".length);
cut("  grounding.update(dt);   // damage stamps, fighters' ground shadow, static sun map\n", "", "frame update");
cut("        grounding.update(dt);\n", "", "step update");
cut("post, grounding,", "post,", "__FFG3D__ field");
if (boot.includes("grounding")) throw new Error("boot.js: a grounding reference survived the revert");

const BODY = { "runtime/view/sand.js": head("runtime/view/sand.js"), "runtime/boot.js": boot };
// --dump=<file>: write the BEFORE boot.js there and exit (to check the revert).
if (arg("dump")) { fs.writeFileSync(arg("dump"), boot); console.log("wrote", arg("dump")); process.exit(0); }

const p = await page(port);
await p.send("Network.enable");
await p.send("Network.setCacheDisabled", { cacheDisabled: true });
const served = [];
p.on("Fetch.requestPaused", async (e) => {
  const rel = Object.keys(BODY).find((k) => e.request.url.split("?")[0].endsWith("/colosseum/" + k));
  try {
    if (!rel) { await p.send("Fetch.continueRequest", { requestId: e.requestId }); return; }
    served.push(rel);
    await p.send("Fetch.fulfillRequest", {
      requestId: e.requestId, responseCode: 200,
      responseHeaders: [{ name: "Content-Type", value: "text/javascript; charset=utf-8" }, { name: "Cache-Control", value: "no-store" }],
      body: Buffer.from(BODY[rel], "utf8").toString("base64"),
    });
  } catch (err) { console.log("fetch err", err.message); }
});
await p.send("Fetch.enable", { patterns: Object.keys(BODY).map((k) => ({ urlPattern: "*/colosseum/" + k + "*", requestStage: "Request" })) });
console.log(`serving BEFORE versions for ${seconds}s: ${Object.keys(BODY).join(", ")}`);
for (let i = 0; i < seconds * 4; i++) { await sleep(250); if (served.length >= 2 && i > 120) break; }
console.log("served:", served.join(", "));
await p.send("Fetch.disable");
p.close();
process.exit(0);
