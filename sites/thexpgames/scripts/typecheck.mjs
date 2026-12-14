// Type-checks the site. Diagnostics that live in ../../src (the shared forgeflowgames.com code, which this project must not
// edit) are reported as "shared" and do not fail the check; anything in this project does.
import { spawnSync } from "node:child_process";
const r = spawnSync("npx", ["tsc", "--noEmit", "--pretty", "false"], { encoding: "utf8", shell: true });
const lines = (r.stdout + r.stderr).split(/\r?\n/).filter((l) => /error TS/.test(l));
const shared = lines.filter((l) => l.startsWith("../../src/"));
const own = lines.filter((l) => !l.startsWith("../../src/"));
for (const l of shared) console.log("[shared, ignored] " + l.slice(0, 200));
for (const l of own) console.error(l.slice(0, 300));
if (own.length) { console.error(`typecheck: ${own.length} error(s)`); process.exit(1); }
console.log("typecheck: ok");
