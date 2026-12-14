// Production crawler. Usage: node scripts/crawl.mjs [origin ...] [--no-play] [--json out.json]
// For each origin: protocol/host/slash redirect rules, robots + sitemap validity, every sitemap URL (must be 200, no redirect),
// then every page is RENDERED in Chromium and every request it makes (img/script/css/font/manifest/favicons/og image/iframes/XHR) plus every
// internal link in the DOM is checked. Also checks the registry's game_url / thumbnail / hero / screenshot URLs on the games CDN and launches
// each game (Play button) to confirm its iframe document loads. Prints non-200s, redirect chains, mixed content, console errors, head-tag gaps.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dns from "node:dns";
import { chromium } from "playwright";

// RESOLVE_IP=1.2.3.4 pins thexpgames.com / www to that edge IP (for machines whose resolver has not picked the new zone up yet; TLS + Host still real)
const PIN = process.env.RESOLVE_IP;
if (PIN) {
  const orig = dns.lookup;
  dns.lookup = (host, opts, cb) => { if (typeof opts === "function") { cb = opts; opts = {}; } if (/(^|\.)thexpgames\.com$/.test(host)) return opts?.all ? cb(null, [{ address: PIN, family: 4 }]) : cb(null, PIN, 4); return orig(host, opts, cb); };
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const noPlay = args.includes("--no-play");
const jIdx = args.indexOf("--json");
const jsonOut = jIdx >= 0 ? args[jIdx + 1] : null;
const origins = args.filter((a, i) => /^https?:\/\//.test(a) && args[i - 1] !== "--json");
if (!origins.length) origins.push("https://thexpgames.com");
const CDN = "https://forgeflow-games-cdn.isimcha85.workers.dev";
const registry = JSON.parse(fs.readFileSync(path.join(root, ".cache/registry-full.json"), "utf8"));

const findings = []; let checked = 0;
const bad = (kind, url, detail) => findings.push({ kind, url, detail });
const get = async (url, init = {}) => { checked++; try { return await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(30000), ...init }); } catch (e) { return { status: 0, headers: new Headers(), error: String(e.cause?.code || e.message) }; } };

async function pool(items, n, fn) { const q = [...items]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); })); }

async function crawlOrigin(origin, browser) {
  const u = new URL(origin); const mirror = !/(^|\.)thexpgames\.com$/.test(u.hostname); // *.pages.dev mirror: canonical URLs name thexpgames.com
  const apex = mirror ? "thexpgames.com" : u.hostname.replace(/^www\./, "");
  console.log(`\n=== ${origin} ===`);
  // 1. redirect + error rules
  const rules = [
    [`http://${apex}/`, [301, 308], `https://${apex}/`], [`https://www.${apex}/`, [301, 308], `https://${apex}/`], [`https://www.${apex}/games/checkers`, [301, 308], `https://${apex}/games/checkers`],
    [`http://www.${apex}/games`, [301, 308], null],
  ];
  if (!mirror && u.hostname === apex) for (const [from, codes, to] of rules) {
    const r = await get(from); const loc = r.headers.get?.("location");
    if (!codes.includes(r.status)) bad("redirect-rule", from, `expected ${codes.join("/")} got ${r.status}${r.error ? " " + r.error : ""}`);
    else if (to && loc !== to && loc !== to.replace("https://", "https://")) bad("redirect-rule", from, `expected -> ${to}, got -> ${loc}`);
  }
  if (!u.hostname.startsWith("www.")) for (const [p, want] of [["/games/checkers/", [301, 308]], ["/games/checkers.html", [301, 308]], ["/this-page-does-not-exist", [404]], ["/games/not-a-game", [404]], ["/category/not-a-genre", [404]]]) {
    const r = await get(origin + p); if (!want.includes(r.status)) bad("status-rule", origin + p, `expected ${want.join("/")} got ${r.status}`);
  }
  const nf = u.hostname.startsWith("www.") ? { status: 0 } : await get(origin + "/this-page-does-not-exist"); if (nf.status === 404) { const t = await nf.text(); if (!/404/.test(t) || !/href="\/"/.test(t)) bad("404-page", origin, "404 body lacks branding/home link"); }
  if (u.hostname.startsWith("www.")) { // www host: only the redirect behaviour matters (everything else is crawled on the apex)
    for (const p of ["/", "/games", "/games/checkers", "/games?genre=action", "/sitemap.xml", "/nope"]) { const r = await get(origin + p); const loc = r.headers.get?.("location"); if (![301, 308].includes(r.status) || loc !== "https://" + apex + p) bad("www-redirect", origin + p, `got ${r.status} -> ${loc}`); }
    console.log("www redirect checks done"); return;
  }
  // 2. robots + sitemap
  const rb = await get(origin + "/robots.txt"); const rbt = rb.status === 200 ? await rb.text() : "";
  if (rb.status !== 200) bad("robots", origin + "/robots.txt", `status ${rb.status}`);
  else { if (!/^Sitemap: https:\/\/[^\s]+\/sitemap\.xml/m.test(rbt)) bad("robots", "robots.txt", "no absolute Sitemap line"); if (/^Disallow:\s*\/\s*$/m.test(rbt)) bad("robots", "robots.txt", "blocks the whole site"); }
  const sm = await get(origin + "/sitemap.xml"); let locs = [];
  if (sm.status !== 200) bad("sitemap", origin + "/sitemap.xml", `status ${sm.status}`);
  else {
    const xml = await sm.text();
    if (!/^<\?xml/.test(xml) || !/<urlset[^>]+sitemaps\.org/.test(xml)) bad("sitemap", "sitemap.xml", "not a valid urlset");
    locs = [...xml.matchAll(/<url><loc>([^<]+)<\/loc><lastmod>([^<]+)<\/lastmod>/g)];
    if (locs.length !== (xml.match(/<url>/g) || []).length) bad("sitemap", "sitemap.xml", "some <url> lack loc/lastmod");
    for (const m of locs) { if (!/^\d{4}-\d{2}-\d{2}$/.test(m[2])) bad("sitemap", m[1], `bad lastmod ${m[2]}`); if (!m[1].startsWith("https://" + apex + "/") && m[1] !== "https://" + apex) bad("sitemap", m[1], "not an absolute apex-https URL"); }
    console.log(`sitemap: ${locs.length} urls`);
  }
  const pages = new Set(locs.map((m) => m[1].replace("https://" + apex, origin).replace(/\/$/, "") || origin));
  const linkFrom = new Map(); pages.add(origin + "/");
  for (const rel of ["/achievements", "/leaderboards", "/profile"]) pages.add(origin + rel);
  // 3. sitemap URLs raw: 200, no redirect, has head tags
  await pool([...pages], 8, async (p) => {
    const r = await get(p === origin ? p + "/" : p); if (r.status !== 200) { bad("page-status", p, `${r.status} ${r.headers.get?.("location") || r.error || ""}`); return; }
    const h = await r.text();
    const want = p.replace(origin, "https://" + apex) + (p === origin ? "/" : "");
    const can = /<link rel="canonical" href="([^"]+)"/.exec(h)?.[1];
    const isApp = /\/(profile|achievements|leaderboards|auth)/.test(p);
    if (!isApp && can !== want.replace(/\/$/, "") && can !== want) bad("head", p, `canonical ${can} != ${want}`);
    for (const [name, re] of [["title", /<title>[^<]{5,}<\/title>/], ["description", /<meta name="description" content="[^"]{30,}"/], ["og:image", /og:image" content="https:\/\//], ["twitter:card", /twitter:card/], ["theme-color", /theme-color/], ["lang", /<html lang="en"/], ["viewport", /name="viewport"/], ["json-ld", /application\/ld\+json/]]) if (!re.test(h)) bad("head", p, `missing ${name}`);
    if (!isApp && !/index, follow/.test(h)) bad("head", p, "not indexable");
  });
  // 4. rendered crawl
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const seen = new Set(), assetSeen = new Map(), queue = [...pages]; const internalLinks = new Set();
  const render = async (url) => {
    if (seen.has(url)) return; seen.add(url);
    const pg = await ctx.newPage(); const errs = [];
    pg.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
    pg.on("pageerror", (e) => errs.push("pageerror " + e.message));
    pg.on("response", (r) => {
      const ru = r.url(), st = r.status(); if (ru.startsWith("data:") || ru.startsWith("blob:")) return;
      if (ru.startsWith("http://")) bad("mixed-content", url, ru);
      if (!assetSeen.has(ru)) assetSeen.set(ru, st);
      if (st >= 300 && st !== 304) bad("asset-status", ru, `${st} (on ${url})`);
    });
    try {
      await pg.goto(url, { waitUntil: "networkidle", timeout: 45000 }); await pg.waitForTimeout(900);
      await pg.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 90)); } });
      await pg.waitForTimeout(700);
      const info = await pg.evaluate(() => ({
        links: [...document.querySelectorAll("a[href]")].map((a) => a.href),
        brokenImgs: [...document.images].filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.currentSrc || i.src),
        noAlt: [...document.images].filter((i) => !i.hasAttribute("alt")).length,
        icons: [...document.querySelectorAll('link[rel~="icon"],link[rel="apple-touch-icon"],link[rel="manifest"]')].map((l) => l.href),
        og: [...document.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"]')].map((m) => m.content),
        h1: document.querySelectorAll("h1").length, main: document.querySelectorAll("main").length, scrollW: document.documentElement.scrollWidth, vw: innerWidth,
      }));
      for (const l of info.links) { try { const lu = new URL(l); if (lu.hostname.replace(/^www\./, "") === apex || lu.origin === origin) { lu.hash = ""; const k = origin + lu.pathname + lu.search; internalLinks.add(k); if (!linkFrom.has(k)) linkFrom.set(k, url); } } catch {} }
      for (const b of info.brokenImgs) { if (assetSeen.get(b) === 200 || b === "") continue; const r = await get(b); assetSeen.set(b, r.status); if (r.status !== 200) bad("broken-image", b, `${r.status} on ${url}`); } // lazy/off-screen images are only "incomplete", so confirm by fetching
      for (const e of errs) bad("console-error", url, e.slice(0, 200));
      if (info.noAlt) bad("a11y", url, `${info.noAlt} <img> without alt attribute`);
      if (info.h1 !== 1) bad("a11y", url, `${info.h1} <h1> elements`);
      if (info.main < 1) bad("a11y", url, "no <main> landmark");
      if (info.scrollW > info.vw + 1) bad("layout", url, `horizontal overflow ${info.scrollW} > ${info.vw}`);
      for (const x0 of [...info.icons, ...info.og]) { const x = mirror ? x0.replace("https://thexpgames.com", origin) : x0; if (assetSeen.has(x)) continue; const r = await get(x); assetSeen.set(x, r.status); if (r.status !== 200) bad("asset-status", x, `${r.status} (head link on ${url})`); }
    } catch (e) { bad("render-failed", url, String(e.message).slice(0, 160)); }
    await pg.close();
  };
  await pool(queue, 4, render);
  // follow internal links discovered in the DOM that were not in the sitemap
  const extra = [...internalLinks].map((l) => l.replace(/\/$/, "") || origin).filter((l) => !pages.has(l) && !seen.has(l));
  for (const l of extra) { const r = await get(l); if (r.status !== 200) bad("link-status", l, `${r.status} ${r.headers.get?.("location") || ""} (linked from ${linkFrom.get(l)})`); }
  console.log(`rendered ${seen.size} pages, ${assetSeen.size} distinct requests observed, ${internalLinks.size} internal links, ${extra.length} not in sitemap`);
  await ctx.close();
}

async function crawlGames(origin, browser) {
  console.log(`\n--- games CDN + launch (${origin}) ---`);
  const urls = new Set();
  for (const g of registry) { for (const k of ["game_url", "thumbnail_url", "hero_image_url"]) if (g[k]) urls.add(g[k]); for (const s of g.screenshot_urls || []) urls.add(s); }
  let n = 0; await pool([...urls], 8, async (x) => { const r = await get(x); n++; if (r.status !== 200) bad("cdn-asset", x, String(r.status)); if ((r.headers.get?.("content-type") || "").includes("html") === false && /game_url|index\.html/.test(x)) bad("cdn-asset", x, "not html"); });
  console.log(`checked ${n} CDN urls (game_url, thumbnails, hero, screenshots)`);
  if (noPlay) return;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); let ok = 0;
  await pool(registry, 4, async (g) => {
    const pg = await ctx.newPage(); const errs = []; let frameStatus = null;
    pg.on("console", (m) => { if (m.type() === "error" && /Content Security Policy|Refused to|CSP/i.test(m.text())) errs.push(m.text().slice(0, 160)); });
    pg.on("response", (r) => { if (r.url().startsWith(g.game_url.split("?")[0])) frameStatus = frameStatus ?? r.status(); });
    try {
      await pg.goto(`${origin}/games/${g.slug}`, { waitUntil: "domcontentloaded", timeout: 40000 });
      const btn = pg.getByRole("button", { name: /^Play/ }).first(); await btn.waitFor({ timeout: 15000 }); await btn.click();
      await pg.waitForSelector("iframe", { timeout: 15000 }); await pg.waitForTimeout(2500);
      const src = await pg.locator("iframe").first().getAttribute("src");
      if (!src?.startsWith(CDN)) bad("game-launch", g.slug, `iframe src ${src}`); else if (frameStatus !== 200) bad("game-launch", g.slug, `iframe document status ${frameStatus}`); else ok++;
      for (const e of errs) bad("csp", g.slug, e);
    } catch (e) { bad("game-launch", g.slug, String(e.message).split("\n")[0].slice(0, 140)); }
    await pg.close();
  });
  console.log(`launched ${ok}/${registry.length} games (iframe document 200)`);
  await ctx.close();
}

const browser = await chromium.launch(PIN ? { args: [`--host-resolver-rules=MAP thexpgames.com ${PIN}, MAP www.thexpgames.com ${PIN}`] } : {});
for (const o of origins) await crawlOrigin(o, browser);
await crawlGames(origins[0], browser);
await browser.close();
const by = {}; for (const f of findings) (by[f.kind] ||= []).push(f);
console.log(`\n=== SUMMARY: ${checked} direct fetches + rendered crawl; ${findings.length} finding(s) ===`);
for (const [k, v] of Object.entries(by)) { console.log(`\n[${k}] ${v.length}`); for (const f of v.slice(0, 25)) console.log(`  ${f.url}  ${f.detail}`); if (v.length > 25) console.log(`  ... +${v.length - 25} more`); }
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(findings, null, 1));
process.exit(findings.length ? 1 : 0);
