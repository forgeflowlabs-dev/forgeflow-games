// IndexNow: tell Bing (and every other IndexNow engine) which URLs changed, instead of waiting to be recrawled.
// Usage: node scripts/indexnow.mjs [--all]   (default: only sitemap URLs whose lastmod is within the last 2 days)
// Reads dist/sitemap.xml, so run it after `npm run build`. The key is public by design: ownership is proven by fetching it from
// https://thexpgames.com/<key>.txt (public/<key>.txt), which this script checks before it submits anything.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KEY = "33c55cdf616f932db375444dad82670d";
const HOST = "thexpgames.com";
const KEY_LOCATION = `https://${HOST}/${KEY}.txt`;
const ENDPOINT = "https://api.indexnow.org/indexnow";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const all = process.argv.includes("--all");

const xml = fs.readFileSync(path.join(root, "dist/sitemap.xml"), "utf8");
const entries = [...xml.matchAll(/<url><loc>([^<]+)<\/loc>(?:<lastmod>([^<]*)<\/lastmod>)?/g)].map((m) => ({ url: m[1], lastmod: m[2] || "" }));
const cutoff = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
const urls = entries.filter((e) => all || (e.lastmod && e.lastmod >= cutoff)).map((e) => e.url);
if (!urls.length) { console.log(`[indexnow] nothing changed since ${cutoff}: nothing to submit (use --all to send every URL)`); process.exit(0); }

// The key file must already be live, or IndexNow answers 403 and the submission is wasted.
const live = await fetch(KEY_LOCATION, { signal: AbortSignal.timeout(20000) }).then((r) => (r.ok ? r.text() : null), () => null);
if (live?.trim() !== KEY) { console.error(`[indexnow] key file is not live at ${KEY_LOCATION} yet: deploy first, then run this again`); process.exit(1); }

const res = await fetch(ENDPOINT, {
  method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, signal: AbortSignal.timeout(30000),
  body: JSON.stringify({ host: HOST, key: KEY, keyLocation: KEY_LOCATION, urlList: urls }),
});
const note = { 200: "OK, URLs received", 202: "accepted, key validation pending", 400: "bad request", 403: "key not valid or key file not found", 422: "URLs do not belong to the host or key mismatch", 429: "too many requests" }[res.status] || "unexpected";
console.log(`[indexnow] submitted ${urls.length} URL(s) -> HTTP ${res.status} (${note})`);
process.exit(res.status === 200 || res.status === 202 ? 0 : 1);
