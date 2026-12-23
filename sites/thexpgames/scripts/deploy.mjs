// PRODUCTION deploy of dist/ to Cloudflare Pages project "thexpgames" in the forgeflowlabs1 account (serves thexpgames.com + www).
// Run `npm run build` first (no PREVIEW). Credentials come from api_config.json at run time and are never printed or written.
import fs from "node:fs";
import { spawnSync } from "node:child_process";
const cfg = JSON.parse(fs.readFileSync(process.env.APPDATA + "/Nomi/api_config.json", "utf8"));
const t = cfg?.cloudflare?.tokens?.forgeflowlabs1;
if (!t?.token || !t?.account_id) { console.error("no forgeflowlabs1 token/account_id in api_config"); process.exit(1); }
if (fs.readFileSync("dist/robots.txt", "utf8").includes("Disallow: /")) { console.error("dist was built with PREVIEW=1 (noindex). Rebuild without it."); process.exit(1); }
const env = { ...process.env, CLOUDFLARE_API_TOKEN: t.token, CLOUDFLARE_ACCOUNT_ID: t.account_id };
const r = spawnSync("npx", ["wrangler", "pages", "deploy", "dist", "--project-name", "thexpgames", "--branch", "main", "--commit-dirty=true"], { env, stdio: "inherit", shell: true });
if (r.status === 0) {
  // Tell Bing and the other IndexNow engines which pages changed. Never fails the deploy: a ping problem is only a warning.
  await new Promise((done) => setTimeout(done, 10000)); // let the new deployment (and the key file) go live first
  const ping = spawnSync(process.execPath, ["scripts/indexnow.mjs"], { stdio: "inherit" });
  if (ping.status !== 0) console.warn("[deploy] IndexNow ping did not succeed (deploy itself is fine); run `node scripts/indexnow.mjs` later");
}
process.exit(r.status ?? 1);
