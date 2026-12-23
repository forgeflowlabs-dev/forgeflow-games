// After `vite build`. Turns the SPA shell into a production-ready static site:
//  - one HTML file per real route (/games/<slug>, /category/<genre>, /about ...) with its own title, description, canonical, robots,
//    Open Graph + Twitter tags, JSON-LD (WebSite+Organization everywhere, VideoGame+BreadcrumbList per game) and a crawlable link list
//  - a real 404.html (Cloudflare Pages then answers unknown URLs with HTTP 404 instead of the SPA shell with 200)
//  - sitemap.xml (absolute URLs + lastmod), robots.txt, _headers (security + cache), security.txt, favicon.ico
// Env: SITE_URL (default https://thexpgames.com), PREVIEW=1 (noindex everything; for non-production deploys only).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const SITE = (process.env.SITE_URL || "https://thexpgames.com").replace(/\/$/, "");
const PREVIEW = process.env.PREVIEW === "1";
const NAME = "The XP Games";
const CDN = "https://forgeflow-games-cdn.isimcha85.workers.dev";
const SUPA = "https://qkidwgyapmitrdxnavmi.supabase.co";
const rows = JSON.parse(fs.readFileSync(path.join(root, ".cache/registry-full.json"), "utf8")).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
const snap = JSON.parse(fs.readFileSync(path.join(root, "src/data/registry.json"), "utf8")).games;
const artBy = new Map(snap.map((g) => [g.slug, g.art]));
const tpl = fs.readFileSync(path.join(dist, "index.html"), "utf8");
const BUILD_DATE = new Date().toISOString().slice(0, 10);
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const clip = (t, n = 158) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length <= n ? t : t.slice(0, n - 1).replace(/[\s,.;:–-]+\S*$/, "") + "…"; };
const GENRE = { action: "Action", arcade: "Arcade", adventure: "Adventure", platformer: "Platformers", rpg: "RPG", strategy: "Strategy", board_game: "Board Games", racing: "Racing", fighting: "Fighting", shooter: "Shooter", simulation: "Simulation", builder: "Builder" };
const gname = (g) => GENRE[g] || g;
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`;

const ORG = { "@type": "Organization", "@id": `${SITE}/#org`, name: NAME, alternateName: "XP Games", url: `${SITE}/`, logo: { "@type": "ImageObject", url: `${SITE}/favicon-512.png`, width: 512, height: 512 }, parentOrganization: { "@type": "Organization", name: "ForgeFlow Labs", url: "https://forgeflowlabs.com" } };
const WEBSITE = { "@type": "WebSite", "@id": `${SITE}/#website`, url: `${SITE}/`, name: NAME, description: "Free browser games that level you up. No downloads.", inLanguage: "en", publisher: { "@id": `${SITE}/#org` }, potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: `${SITE}/games?q={search_term_string}` }, "query-input": "required name=search_term_string" } };
const crumbs = (items) => ({ "@type": "BreadcrumbList", itemListElement: items.map(([n, u], i) => ({ "@type": "ListItem", position: i + 1, name: n, item: SITE + u })) });

function page(rel, { preload = "", title, desc, image = `${SITE}/og.png`, noindex = false, graph = [], body = "", type = "website" }) {
  let h = tpl;
  const url = SITE + (rel === "/" ? "/" : rel);
  const set = (re, v) => { if (!re.test(h)) throw new Error(`template lacks ${re}`); h = h.replace(re, () => v); };
  set(/<title>.*?<\/title>/s, `<title>${esc(title)}</title>`);
  set(/<meta name="description" content=".*?" \/>/s, `<meta name="description" content="${esc(desc)}" />`);
  set(/<meta name="robots" content=".*?" \/>/s, `<meta name="robots" content="${noindex || PREVIEW ? "noindex, follow" : "index, follow, max-image-preview:large"}" />`);
  set(/<link rel="canonical" href=".*?" \/>/s, `<link rel="canonical" href="${url}" />`);
  set(/<meta property="og:title" content=".*?" \/>/s, `<meta property="og:title" content="${esc(title)}" />`);
  set(/<meta property="og:description" content=".*?" \/>/s, `<meta property="og:description" content="${esc(desc)}" />`);
  set(/<meta property="og:url" content=".*?" \/>/s, `<meta property="og:url" content="${url}" />`);
  set(/<meta property="og:type" content=".*?" \/>/s, `<meta property="og:type" content="${type}" />`);
  set(/<meta property="og:image" content=".*?" \/>/s, `<meta property="og:image" content="${image}" />`);
  set(/<meta name="twitter:image" content=".*?" \/>/s, `<meta name="twitter:image" content="${image}" />`);
  set(/<meta name="twitter:title" content=".*?" \/>/s, `<meta name="twitter:title" content="${esc(title)}" />`);
  set(/<meta name="twitter:description" content=".*?" \/>/s, `<meta name="twitter:description" content="${esc(desc)}" />`);
  if (image !== `${SITE}/og.png`) {
    h = h.replace(/<meta property="og:image:width" content="1200" \/>/, `<meta property="og:image:width" content="1280" />`).replace(/<meta property="og:image:height" content="630" \/>/, `<meta property="og:image:height" content="720" />`);
  }
  h = h.replace(/https:\/\/thexpgames\.com/g, SITE);
  if (preload) h = h.replace("</head>", `${preload}\n</head>`);
  h = h.replace("</head>", `${ld({ "@context": "https://schema.org", "@graph": [ORG, WEBSITE, ...graph] })}\n</head>`);
  // crawlable summary + links, visually hidden; React replaces #root on mount
  h = h.replace('<div id="root"></div>', `<div id="root"><div style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap"><main>${body}</main></div></div>`);
  // /games/x.html (not /games/x/index.html): Cloudflare Pages then serves the clean URL /games/x with 200 and 308-redirects the
  // .html and trailing-slash variants to it, which matches the canonical + sitemap URLs (no trailing slash).
  const out = rel === "/" ? path.join(dist, "index.html") : path.join(dist, rel.replace(/^\//, "") + ".html");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, h);
}

const nav = `<nav><a href="/">Home</a> <a href="/games">All games</a> ${[...new Set(rows.map((g) => g.genre))].map((g) => `<a href="/category/${g}">${esc(gname(g))}</a>`).join(" ")} <a href="/about">About</a> <a href="/privacy">Privacy</a> <a href="/terms">Terms</a></nav>`;
const gameList = (list) => `<ul>${list.map((g) => `<li><a href="/games/${g.slug}">${esc(g.title)}</a>: ${esc(clip(g.short_description, 120))}</li>`).join("")}</ul>`;
const latest = (list) => list.map((g) => String(g.updated_at || g.created_at || "").slice(0, 10)).filter(Boolean).sort().pop() || BUILD_DATE;
const urls = []; // [loc, lastmod, changefreq, priority]

// ---- home + lists
const heroArt = artBy.get(rows[0].slug); // the home hero opens on the newest game: tell the browser to fetch its image before JS runs
const heroPre = heroArt ? `<link rel="preload" as="image" type="image/webp" fetchpriority="high" imagesrcset="${[480, 800, 1280].map((w) => `/art/${rows[0].slug}.${heroArt.v}.${w}.webp ${w}w`).join(", ")}" imagesizes="(min-width:1024px) 600px, 92vw" />` : "";
page("/", { preload: heroPre, title: `${NAME}: Free browser games that level you up`, desc: "Play free browser games instantly: action, strategy, RPG, arcade and board games. No downloads. Earn XP and unlock achievements as you play on The XP Games.", body: `<h1>${NAME}: free browser games that level you up</h1>${nav}${gameList(rows)}` });
urls.push(["/", latest(rows), "daily", "1.0"]);
page("/games", { title: `All ${rows.length} free browser games | ${NAME}`, desc: `Browse all ${rows.length} free browser games: action, arcade, strategy, RPG and board games. No downloads., play instantly on desktop or phone.`, graph: [crumbs([["Home", "/"], ["All games", "/games"]])], body: `<h1>All games</h1>${nav}${gameList(rows)}` });
urls.push(["/games", latest(rows), "daily", "0.9"]);

// ---- games
for (const g of rows) {
  const art = artBy.get(g.slug);
  const image = art ? `${SITE}/art/${g.slug}.${art.v}.1280.webp` : g.hero_image_url || g.thumbnail_url || `${SITE}/og.png`;
  const rel = `/games/${g.slug}`;
  const desc = clip(g.short_description || g.description || `Play ${g.title}, a free ${gname(g.genre).toLowerCase()} game, in your browser.`) ;
  const lm = String(g.updated_at || g.created_at || BUILD_DATE).slice(0, 10);
  // The game page's largest paint is the 1280px art (Game.tsx background glow, plain src). React only requests it after JS runs, so tell the
  // browser to fetch that exact URL while parsing the HTML. href (not srcset) on purpose: it must match the glow <img src> byte for byte.
  const artPre = art ? `<link rel="preload" as="image" type="image/webp" fetchpriority="high" href="/art/${g.slug}.${art.v}.1280.webp" />` : "";
  page(rel, {
    preload: artPre,
    title: `Play ${g.title} free online | ${NAME}`, desc, image, type: "website",
    graph: [
      { "@type": "VideoGame", "@id": `${SITE}${rel}#game`, name: g.title, url: SITE + rel, description: clip(g.description || g.short_description || "", 500), image, genre: gname(g.genre), gamePlatform: "Web browser", applicationCategory: "Game", operatingSystem: "Any (runs in a web browser)", playMode: (g.tags || []).includes("multiplayer") ? ["SinglePlayer", "MultiPlayer"] : "SinglePlayer", inLanguage: "en", datePublished: String(g.created_at || "").slice(0, 10) || undefined, dateModified: lm, isAccessibleForFree: true, publisher: { "@id": `${SITE}/#org` }, offers: { "@type": "Offer", price: "0", priceCurrency: "USD", availability: "https://schema.org/InStock" } },
      crumbs([["Home", "/"], ["All games", "/games"], [gname(g.genre), `/category/${g.genre}`], [g.title, rel]]),
    ],
    body: `<h1>${esc(g.title)}</h1>${nav}<p>${esc(g.short_description || "")}</p><p>${esc(clip(g.description, 700))}</p><p>Genre: <a href="/category/${g.genre}">${esc(gname(g.genre))}</a></p>`,
  });
  urls.push([rel, lm, "weekly", "0.8"]);
}
// ---- categories
const genres = [...new Set(rows.map((g) => g.genre))];
for (const gn of genres) {
  const rel = `/category/${gn}`, list = rows.filter((g) => g.genre === gn);
  page(rel, { title: `${gname(gn)} games: play ${list.length} free online | ${NAME}`, desc: `Play ${list.length} free ${gname(gn).toLowerCase()} ${list.length === 1 ? "game" : "games"} in your browser on ${NAME}. No downloads.`, graph: [crumbs([["Home", "/"], ["All games", "/games"], [gname(gn), rel]])], body: `<h1>${esc(gname(gn))} games</h1>${nav}${gameList(list)}` });
  urls.push([rel, latest(list), "weekly", "0.7"]);
}
// ---- static + non-indexed app routes
const STATIC = [
  ["/about", "About The XP Games", `The XP Games is a free arcade of ${rows.length} browser games built by ForgeFlow Labs: action, arcade, strategy, RPG and board games with no downloads.`, "0.5"],
  ["/privacy", "Privacy", "How The XP Games handles your data: what we store, what stays on your device, and how to delete your account.", "0.3"],
  ["/terms", "Terms of use", "The rules for using The XP Games, our free browser game arcade.", "0.3"],
];
for (const [rel, t, d, pr] of STATIC) { page(rel, { title: `${t} | ${NAME}`, desc: d, graph: [crumbs([["Home", "/"], [t, rel]])], body: `<h1>${esc(t)}</h1>${nav}` }); urls.push([rel, BUILD_DATE, "monthly", pr]); }
const APP = [["/profile", "Your profile", "Your XP, level, favourites and saved games on The XP Games."], ["/achievements", "Achievements", "Every achievement across the arcade and the XP it is worth."], ["/leaderboards", "Leaderboards", "Weekly leaderboards across the games on The XP Games."], ["/auth/callback", "Signing you in", "Finishing sign-in to The XP Games."]];
for (const [rel, t, d] of APP) page(rel, { title: `${t} | ${NAME}`, desc: d, noindex: true, body: `<h1>${esc(t)}</h1>${nav}` });

// ---- sitemap / robots
const sm = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, lm, cf, pr]) => `  <url><loc>${SITE}${u === "/" ? "/" : u}</loc><lastmod>${lm}</lastmod><changefreq>${cf}</changefreq><priority>${pr}</priority></url>`).join("\n")}\n</urlset>\n`;
fs.writeFileSync(path.join(dist, "sitemap.xml"), sm);
fs.writeFileSync(path.join(dist, "robots.txt"), PREVIEW ? "User-agent: *\nDisallow: /\n" : `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);

// ---- 404.html (self-contained: no JS, no external fonts; safe to serve for 403/404 style failures)
const lockup = fs.readFileSync(path.join(root, "src/assets/lockup-neon.svg"), "utf8").replace(/<title>.*?<\/title>/, "").replace(/role="img" aria-label="[^"]*"/, 'aria-hidden="true"');
const pick = rows.slice(0, 6);
fs.writeFileSync(path.join(dist, "404.html"), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="theme-color" content="#070914"><meta name="color-scheme" content="dark">
<title>Page not found | ${NAME}</title><meta name="description" content="That page does not exist. Head back to ${NAME} to find a free browser game.">
<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:radial-gradient(900px 500px at 10% 0,rgba(255,43,214,.18),transparent 60%),radial-gradient(900px 500px at 100% 100%,rgba(25,227,255,.16),transparent 60%),#070914;color:#f4f5ff;font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:640px;text-align:center}.logo svg{height:52px;width:auto;overflow:visible;filter:drop-shadow(0 0 6px rgba(255,43,214,.45)) drop-shadow(0 0 18px rgba(25,227,255,.3))}
h1{font-size:clamp(64px,16vw,120px);line-height:1;margin:.3em 0 .1em;background:linear-gradient(100deg,#ff2bd6,#8b5cff,#19e3ff);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 18px rgba(255,43,214,.35))}
p{color:#a9b2d6;margin:.4em 0 1.4em}.row{display:flex;flex-wrap:wrap;gap:12px;justify-content:center}
a.btn{display:inline-block;padding:12px 22px;border-radius:999px;font-weight:700;text-decoration:none;color:#070914;background:linear-gradient(100deg,#ff2bd6,#8b5cff,#19e3ff);box-shadow:0 0 24px -4px rgba(255,43,214,.6)}
a.ghost{background:none;color:#f4f5ff;border:1px solid rgba(25,227,255,.45)}a:focus-visible{outline:3px solid #19e3ff;outline-offset:3px}
ul{list-style:none;padding:0;margin:28px 0 0;display:flex;flex-wrap:wrap;gap:8px;justify-content:center}ul a{color:#19e3ff;text-decoration:none;border:1px solid rgba(255,255,255,.14);border-radius:999px;padding:6px 14px;font-size:14px}ul a:hover{border-color:#19e3ff}</style></head>
<body><main><a class="logo" href="/" aria-label="${NAME} home">${lockup}</a><h1>404</h1><p>That page does not exist, or the game has moved. Try one of these instead.</p>
<div class="row"><a class="btn" href="/">Back to the arcade</a><a class="btn ghost" href="/games">Browse all ${rows.length} games</a></div>
<ul aria-label="Popular starting points">${pick.map((g) => `<li><a href="/games/${g.slug}">${esc(g.title)}</a></li>`).join("")}</ul></main></body></html>\n`);

// ---- security.txt, humans, favicon.ico
fs.mkdirSync(path.join(dist, ".well-known"), { recursive: true });
const exp = new Date(Date.now() + 360 * 864e5).toISOString().replace(/\.\d+Z$/, "Z");
fs.writeFileSync(path.join(dist, ".well-known/security.txt"), `Contact: mailto:sales@forgeflowlabs.com\nExpires: ${exp}\nPreferred-Languages: en\nCanonical: ${SITE}/.well-known/security.txt\n`);
const png = async (f, s) => (s ? sharp(path.join(dist, f)).resize(s, s).png().toBuffer() : fs.readFileSync(path.join(dist, f)));
const imgs = [[16, await png("favicon-16.png")], [32, await png("favicon-32.png")], [48, await png("favicon-192.png", 48)]];
const hdr = Buffer.alloc(6); hdr.writeUInt16LE(1, 2); hdr.writeUInt16LE(imgs.length, 4);
let off = 6 + 16 * imgs.length; const dir = [];
for (const [s, b] of imgs) { const e = Buffer.alloc(16); e[0] = s; e[1] = s; e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(b.length, 8); e.writeUInt32LE(off, 12); off += b.length; dir.push(e); }
fs.writeFileSync(path.join(dist, "favicon.ico"), Buffer.concat([hdr, ...dir, ...imgs.map((i) => i[1])]));

// ---- headers
const CSP = [
  "default-src 'self'", "base-uri 'self'", "object-src 'none'", "form-action 'self'", "frame-ancestors 'self'",
  `script-src 'self' https://static.cloudflareinsights.com https://www.googletagmanager.com`, `style-src 'self' 'unsafe-inline'`, `font-src 'self'`,
  `img-src 'self' data: blob: ${CDN} ${SUPA} https://*.googleusercontent.com https://*.google-analytics.com https://*.googletagmanager.com`,
  `media-src 'self' blob: ${CDN}`,
  `connect-src 'self' ${SUPA} wss://${SUPA.slice(8)} https://cloudflareinsights.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com`,
  `frame-src ${CDN}`,
  "manifest-src 'self'", "worker-src 'self' blob:", "upgrade-insecure-requests",
].join("; ");
const GAMEPOL = `(self "${CDN}")`;
fs.writeFileSync(path.join(dist, "_headers"), `/*
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Content-Type-Options: nosniff
  X-Frame-Options: SAMEORIGIN
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: accelerometer=${GAMEPOL}, autoplay=${GAMEPOL}, fullscreen=${GAMEPOL}, gamepad=${GAMEPOL}, clipboard-write=(self), camera=(), microphone=(), geolocation=(), payment=(), usb=()
  Content-Security-Policy: ${CSP}
  Cross-Origin-Opener-Policy: same-origin-allow-popups
${PREVIEW ? "  X-Robots-Tag: noindex, nofollow\n" : ""}
/assets/*
  Cache-Control: public, max-age=31536000, immutable
/art/*
  Cache-Control: public, max-age=31536000, immutable
/brand/*
  Cache-Control: public, max-age=604800
/favicon*
  Cache-Control: public, max-age=86400
/apple-touch-icon.png
  Cache-Control: public, max-age=86400
/og.png
  Cache-Control: public, max-age=86400
/site.webmanifest
  Content-Type: application/manifest+json; charset=utf-8
  Cache-Control: public, max-age=86400
/sitemap.xml
  Content-Type: application/xml; charset=utf-8
  Cache-Control: public, max-age=3600
/robots.txt
  Cache-Control: public, max-age=3600
/ads-config.json
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=300
/forgeflow-sdk.js
  Access-Control-Allow-Origin: *
  Cross-Origin-Resource-Policy: cross-origin
  Cache-Control: public, max-age=3600
/.well-known/security.txt
  Content-Type: text/plain; charset=utf-8
  Cache-Control: public, max-age=86400
`);
console.log(`[postbuild] ${rows.length} game pages, ${genres.length} category pages, ${STATIC.length + APP.length} static/app pages, sitemap ${urls.length} urls, 404.html, preview=${PREVIEW}, site=${SITE}`);
