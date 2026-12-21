/**
 * Crater Kings — Unified Headless Verification Runner (`node runtime/sim/run_all_selftests.mjs`).
 * Runs all 7 deterministic simulation, room authority, driving/collider, hazard, economy, end-rule (canyon storm)
 * and Live-mode (real-time reloads, determinism, full matches) suites.
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const dir = dirname(fileURLToPath(import.meta.url));
const suites = [
  "sim.selftest.mjs",
  "room_authority.selftest.mjs",
  "drive.selftest.mjs",
  "hazards.selftest.mjs",
  "economy.selftest.mjs",
  "pressure.selftest.mjs",
  "live.selftest.mjs",
];

const t0 = Date.now();
for (const file of suites) {
  console.log(`\n=== ${file} ===`);
  execFileSync(process.execPath, [join(dir, file)], { stdio: "inherit" });
}
console.log(`\nALL ${suites.length} CRATER KINGS HEADLESS SUITES PASSED (${((Date.now() - t0) / 1000).toFixed(2)}s).`);
