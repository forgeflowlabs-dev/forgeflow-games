// node tools/cast/fix_strip.mjs --port=9888 <a> <b> <dir> [--dist=2.0] [--block] [--out=name] [--every=4] [--n=12] [--cam=1.2,-3.6,1.3]
// Fix lane: a film strip of ONE blow on the in-game bench (the game's own Combat +
// BoutView + CastActor), a frame every few ticks from a side camera -> tools/cast/qc/strip_<out>.jpg parts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { page } from "../rig/cdp.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k, d = null) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (args.includes(`--${k}`) ? true : d); };
const w = args.filter((x) => !x.startsWith("--"));
const [a, b, dir] = [w[0] || "murmillo", w[1] || "thraex", w[2] || "right"];
const port = +opt("port", 9888), dist = +opt("dist", 2.0), every = +opt("every", 4), n = +opt("n", 12), out = opt("out", `${a}_${dir}`);
const cam = String(opt("cam", "1.0,-3.8,1.35")).split(",").map(Number);
const p = await page(port);
await p.eval(fs.readFileSync(path.join(HERE, "ingame_page.js"), "utf8"));
await p.eval("__CASTBENCH__.init()");
const J = JSON.stringify;
await p.eval(`(async () => { const B = __CASTBENCH__; await B.duel(${J(a)}, ${J(b)}, { dist: ${dist} }); B.step(40, { face: 0 }, { face: Math.PI${opt("block") ? ", block: true" : ""} }); B.step(1, { face: 0, attack: true, attackDir: ${J(dir)} }, { face: Math.PI${opt("block") ? ", block: true" : ""} }); })()`);
const dirOut = path.join(HERE, "qc", "strip_" + out); fs.rmSync(dirOut, { recursive: true, force: true }); fs.mkdirSync(dirOut, { recursive: true });
const info = [];
for (let i = 0; i < n; i++) {
  const url = await p.eval(`__CASTBENCH__.shotOf("a", ${J(cam)}, [${dist / 2}, 0, 1.0], { fov: 34 })`);
  fs.writeFileSync(path.join(dirOut, String(i).padStart(2, "0") + ".jpg"), Buffer.from(url.split(",")[1], "base64"));
  info.push(await p.eval(`(() => { const S = __CASTBENCH__.cur, d = S.ra.actor.debug(), e = S.rb.actor.debug ? S.rb.actor.debug() : {}; return { tick: S.tick, a: S.A.phase, ovr: d.override && (d.override.name + "@" + d.override.t + "x" + d.override.rate), held: d.held, sep: d.sep, b: S.Bf.phase, bovr: e.override && e.override.kind, dist: +Math.hypot(S.A.x - S.Bf.x, S.A.z - S.Bf.z).toFixed(2), resteps: d.stats.resteps || 0 }; })()`));
  await p.eval(`__CASTBENCH__.step(${every}, { face: 0 }, { face: Math.PI${opt("block") ? ", block: true" : ""} })`);
}
fs.writeFileSync(path.join(dirOut, "info.json"), JSON.stringify(info, null, 1));
for (const r of info) console.log(J(r));
await p.eval("__CASTBENCH__.end()");
p.close(); process.exit(0);
