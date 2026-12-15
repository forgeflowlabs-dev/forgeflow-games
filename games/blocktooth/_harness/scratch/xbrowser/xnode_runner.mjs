
import fs from 'node:fs';
globalThis.window = globalThis;
(0, eval)(fs.readFileSync(process.argv[2], 'utf8'));
const cfgs = JSON.parse(process.argv[3]);
const ticks = Number(process.argv[4]);
const vsn = Number(process.argv[5]);
const runs = cfgs.map(([t, b, s, m]) => m === 'vsnet' ? globalThis.btProbe.runProbeVsNet(t, b, s, vsn) : m === 'vs' ? globalThis.btProbe.runProbeVs(t, b, s, ticks) : globalThis.btProbe.runProbe(t, b, s, ticks, m));
process.stdout.write(JSON.stringify({ version: 'node ' + process.version, math: globalThis.btProbe.mathHashes(), runs }));
