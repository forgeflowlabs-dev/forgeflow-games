// node serve_before.mjs [--port=9333] [--seconds=120]
// A/B harness for the look lane (PD-01/PD-02). While it runs, the rig Chrome's
// requests for the four files this lane changed are answered with their
// BEFORE versions, so `node boot.mjs ...` started in parallel loads today's
// build with exactly this lane's changes taken out and everything else (other
// lanes' uncommitted work included) as it is in the working tree:
//   runtime/view/post.js, runtime/data/arena_spec.js
//     -> `git show HEAD:<file>` (read-only git)
//   runtime/view/sky.js -> the working tree with the HDR cube put back
//   runtime/boot.js -> the working tree with this lane's crowd-dim line
//     restored (the other two edits only pass an option the HEAD post.js
//     ignores)
// Interception is a second DevTools session on the page; it ends when this
// script exits (modules already loaded stay loaded). Nothing on disk changes.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9333), seconds = +arg("seconds", 120);
const GAME = path.resolve(HERE, "..", "..");
const head = (rel) => execFileSync("git", ["-C", GAME, "show", `HEAD:./${rel}`], { encoding: "utf8", maxBuffer: 1 << 26 });

let boot = fs.readFileSync(path.join(GAME, "runtime/boot.js"), "utf8");
const NEW_DIM = "const dim = (sky.preset && sky.preset.crowdDim) ?? 1.0;";
if (!boot.includes(NEW_DIM)) throw new Error("boot.js crowd-dim line not found: the AFTER build changed; update serve_before.mjs");
boot = boot.replace(NEW_DIM, "const dim = { morning: 0.92, midday: 1.0, afternoon: 1.0, dusk: 0.58 }[tod] ?? 1.0;");
// sky.js: the working tree (other modules already import its new pure
// sunlitAt) with the one behavioural change that is not a no-op under the
// HEAD presets put back: the 8-bit 512 environment cube. Every other new
// preset field falls back to exactly the old derivation when absent.
let sky = fs.readFileSync(path.join(GAME, "runtime/view/sky.js"), "utf8");
const NEW_CUBE = "new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType })";
if (!sky.includes(NEW_CUBE)) throw new Error("sky.js cube line not found; update serve_before.mjs");
sky = sky.replace(NEW_CUBE, "new THREE.WebGLCubeRenderTarget(512)");
const BODY = {
  "runtime/view/post.js": head("runtime/view/post.js"),
  "runtime/view/sky.js": sky,
  "runtime/data/arena_spec.js": head("runtime/data/arena_spec.js"),
  "runtime/boot.js": boot,
};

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
for (let i = 0; i < seconds * 4; i++) { await sleep(250); if (served.length >= 4 && i > 120) break; }
console.log("served:", served.join(", "));
await p.send("Fetch.disable");
p.close();
process.exit(0);
