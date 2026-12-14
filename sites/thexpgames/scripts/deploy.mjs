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
process.exit(r.status ?? 1);
