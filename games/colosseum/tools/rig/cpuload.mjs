// node cpuload.mjs --threads=12 --seconds=15 [--idle] — burns N CPU threads (busy loops in
// worker threads) for S seconds, then exits. The controlled CPU-load switch for
// the Intel-throughput A/B (the iGPU shares the package power budget with the CPU).
import { Worker } from "node:worker_threads";
import os from "node:os";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? +a.slice(k.length + 3) : d; };
const n = arg("threads", 12), s = arg("seconds", 15);
// --idle: IDLE priority class, so the burners only take CPU nobody else wants —
// heat and package power without starving Chrome's threads (separates thermal/power
// throttling of the iGPU from plain CPU starvation).
if (process.argv.includes("--idle")) os.setPriority(0, os.constants.priority.PRIORITY_LOW);
const src = `const end = Date.now() + ${s * 1000}; let x = 0; while (Date.now() < end) { for (let i = 0; i < 1e6; i++) x += Math.sqrt(i * x + 1); }`;
const ws = Array.from({ length: n }, () => new Worker(src, { eval: true }));
await Promise.all(ws.map((w) => new Promise((r) => w.on("exit", r))));
process.exit(0);
