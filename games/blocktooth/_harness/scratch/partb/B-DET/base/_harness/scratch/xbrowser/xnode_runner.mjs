
import fs from 'node:fs';
globalThis.window = globalThis;
(0, eval)(fs.readFileSync(process.argv[2], 'utf8'));
const cfgs = JSON.parse(process.argv[3]);
const ticks = Number(process.argv[4]);
const runs = cfgs.map(([t, b, s, m]) => globalThis.btProbe.runProbe(t, b, s, ticks, m));
process.stdout.write(JSON.stringify({ version: 'node ' + process.version, math: globalThis.btProbe.mathHashes(), runs }));
