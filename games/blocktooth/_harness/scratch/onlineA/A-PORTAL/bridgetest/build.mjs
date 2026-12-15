import { createRequire } from "node:module"; const { build } = createRequire("C:/Users/TestRun/Claude Claw/forgeflow-games/package.json")("esbuild");
import path from "node:path";
const here = process.cwd();
await build({
  entryPoints: ["C:/Users/TestRun/Claude Claw/forgeflow-games/src/lib/gameBridge.ts"],
  bundle: true, format: "iife", globalName: "GB", outfile: path.join(here, "bridge.js"), logLevel: "warning",
  plugins: [{ name: "mocks", setup(b) {
    b.onResolve({ filter: /^\.\/supabase$/ }, () => ({ path: path.join(here, "mock_supabase.ts") }));
    b.onResolve({ filter: /^\.\/auth$/ }, () => ({ path: path.join(here, "mock_auth.ts") }));
  } }],
});
console.log("built");
