// surfcheck_node.mjs (gate w10_walls, offline half): runs the game's own encoder (runtime/3d/royale/surf2k_worker.js) on raw grey planes.
//   node surfcheck_node.mjs <worker.js> <out dir> <kind>:<name>:<w>:<planes> ...     reads <name>.raw, writes <name>.bc7 (every mip level, level 0 first)
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
const [,, worker, dir, ...jobs] = process.argv;
await import(pathToFileURL(worker).href);
const S = globalThis.__surf2k;
for (const j of jobs) {
  const [kind, name, w, n] = j.split(":"), a = fs.readFileSync(path.join(dir, name + ".raw")), u = new Uint8Array(a.buffer, a.byteOffset, a.length);
  const m = kind === "up" ? S.up(u, +w) : S.layer(kind, Array.from({ length: +n }, (_, k) => u.subarray(k * u.length / n, (k + 1) * u.length / n)), +w, u.length / n / w);
  fs.writeFileSync(path.join(dir, name + ".bc7"), Buffer.concat(m.map((x) => Buffer.from(x.buffer, x.byteOffset, x.byteLength))));
}
