// Portal dev server on a fixed port, for the panel render test. Run with cwd = forgeflow-games.
// Why not `npm run dev`: the vike CLI wrapper rejects --port, and with the repo's `ssr.noExternal: true` the dev SSR
// fails on every page ("ReferenceError: module is not defined"; the production build is unaffected). So this
// replicates vite.config.ts minus ssr.noExternal (dev only; the build keeps the real config).
import { pathToFileURL } from "node:url";
import path from "node:path";
const root = process.cwd();
const imp = (p) => import(pathToFileURL(path.join(root, "node_modules", p)).href);
const { createServer } = await imp("vite/dist/node/index.js");
const react = (await imp("@vitejs/plugin-react/dist/index.js")).default;
const vike = (await imp("vike/dist/node/vite/index.js")).default ?? (await imp("vike/dist/node/vite/index.js")).plugin;
const port = Number(process.env.PORT || 5297);
const s = await createServer({
  root,
  configFile: false,
  plugins: [react(), vike({ prerender: true })],
  resolve: { alias: { "@": path.join(root, "src") } },
  server: { port, strictPort: true },
});
await s.listen();
console.log("portal dev up on " + port);
