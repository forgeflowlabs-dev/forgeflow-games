// r4_dbg — print a persona's key operations as its hands carry them out (round 4 debugging)
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const M = await H.loadRoot(path.resolve(HERE, "..", ".."));
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const from = +arg("from", 0), to = +arg("to", 10);
globalThis.__r4dbg = (now, o) => { if (now / 1000 >= from && now / 1000 <= to) console.log((now / 1000).toFixed(3), o.code, o.tap !== undefined ? "tap " + Math.round(o.tap) : o.on ? "down" : "up", "(due " + (o.at / 1000).toFixed(3) + ")"); };
const p = P.makePersona(arg("persona", "duelist"), { seed: +arg("seed", 1), rules: "duel" }); p.intents = new Map(); p.notes = [];
H.runPersonaBout(M, p, arg("bout", "v1"), +arg("seed", 1), { kit: "ladder" });
