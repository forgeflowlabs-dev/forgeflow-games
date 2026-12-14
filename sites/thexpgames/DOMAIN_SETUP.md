# thexpgames.com - setup, deploy and launch checklist

Production: Cloudflare Pages project `thexpgames` in the **forgeflowlabs1** account (mirror https://thexpgames-3bn.pages.dev, noindex by header).
Custom domains attached: `thexpgames.com`, `www.thexpgames.com`. The old isimcha85 `thexpgames` project is obsolete (noindex preview) and can be deleted.

## 1. Deploy (what the lead/agents run)
```
cd sites/thexpgames
npm run build            # production build: indexable, canonical https://thexpgames.com
npm run deploy           # node scripts/deploy.mjs -> wrangler pages deploy dist --project-name thexpgames --branch main
node scripts/crawl.mjs https://thexpgames.com https://www.thexpgames.com    # post-deploy audit (non-zero exit = findings)
```
`deploy.mjs` reads the forgeflowlabs1 token/account from `%APPDATA%\Nomi\api_config.json` at run time (never printed or stored) and refuses to deploy a `PREVIEW=1` build.
New games and per-game pages/sitemap only change on rebuild + redeploy. The game list itself refreshes live from Supabase, but a hard load of a brand-new `/games/<slug>` returns the on-brand 404 until redeployed: run build + deploy after publishing a game.

## 2. DNS / domain (owner or lead, Cloudflare dashboard)
1. Zone `thexpgames.com` must be Active in the forgeflowlabs1 account (nameservers set at the registrar). At the time of the last check `thexpgames.com` did not resolve from this machine (`Could not resolve host`), so the live-domain checks below were NOT run on the real domain yet.
2. Pages > thexpgames > Custom domains: `thexpgames.com` and `www.thexpgames.com` both "Active" (Cloudflare creates the proxied CNAMEs itself).
3. Zone settings: SSL/TLS mode Full (strict); Edge Certificates > Always Use HTTPS ON, Minimum TLS 1.2, Automatic HTTPS Rewrites ON; enable HSTS only if you want it at zone level (the site already sends `Strict-Transport-Security: max-age=31536000; includeSubDomains`).
4. www -> apex and http -> https are enforced in code by `functions/_middleware.ts` (301). Alternative: a zone Redirect Rule `www.thexpgames.com/*` -> `https://thexpgames.com/${1}` (301).

## 3. Supabase (dashboard > Authentication > URL Configuration), owner/lead only
Add these exact entries to **Redirect URLs**:
- `https://thexpgames.com/auth/callback`
- `https://www.thexpgames.com/auth/callback`
- `https://thexpgames-3bn.pages.dev/auth/callback`
- optionally wildcard form: `https://thexpgames.com/**`, `https://www.thexpgames.com/**`, `https://thexpgames-3bn.pages.dev/**`
Site URL can stay `https://forgeflowgames.com` (email links will then point there) or switch to `https://thexpgames.com` if XP Games becomes primary. Email/password sign-in works with the above. Google sign-in: the OAuth client was deleted earlier; recreate it and add `https://thexpgames.com` as an authorized JavaScript origin plus the Supabase callback URL. Reading `games` / `achievements` needs no change (public read with the publishable key).

## 4. Search engines (owner does these; nothing is submitted automatically)
**Google Search Console** (search.google.com/search-console)
1. Add property > Domain > `thexpgames.com`; add the TXT record it shows in Cloudflare DNS; Verify. (Domain property covers www, http and https.)
2. Sitemaps > add `https://thexpgames.com/sitemap.xml` (57 URLs: home, games list, 40 games, 12 categories, about/privacy/terms).
3. URL Inspection > test `https://thexpgames.com/` > Request indexing for the home page and a couple of game pages.
4. Watch Pages > "Why pages aren't indexed" for the first two weeks; "Crawled, currently not indexed" on thin game pages is normal at first.
**Bing Webmaster Tools** (bing.com/webmasters): Import from Google Search Console (one click), or add the site, verify by DNS CNAME, then submit `https://thexpgames.com/sitemap.xml`. This also covers DuckDuckGo/Yahoo/Ecosia.
**Optional**: set `brand.analyticsId` in `src/brand.ts` only if you add analytics (none by default; the CSP would need the analytics host added in `scripts/postbuild.mjs`).

## 5. What the build ships (so you know what to expect)
- Clean URLs without trailing slash (`/games/checkers`); `/games/checkers/` and `/games/checkers.html` 308-redirect there. Canonical, sitemap and Open Graph URLs all use the same form.
- Real `404.html` (HTTP 404 for unknown URLs, on-brand, links back). Cloudflare Free cannot customise 5xx pages; the 404 page is self-contained (no JS, no external fonts).
- `robots.txt` (allow all + Sitemap line), `sitemap.xml` with lastmod, `.well-known/security.txt` (contact sales@forgeflowlabs.com; expiry date is baked in at build, so rebuild at least yearly), `humans.txt`, `site.webmanifest`, favicon.ico/svg/png set, apple-touch-icon, 1200x630 OG image.
- JSON-LD on every page: Organization + WebSite (with SearchAction -> `/games?q=`); per game: VideoGame + BreadcrumbList; categories: BreadcrumbList. No ratings or reviews (none exist).
- Headers (`dist/_headers`, generated in `scripts/postbuild.mjs`): HSTS, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy (fullscreen/gamepad/autoplay/accelerometer delegated to the games CDN), CSP (self + games CDN iframe + Supabase + data/blob images; no third-party scripts), immutable cache for `/assets/*` and `/art/*`, revalidate for HTML.
- If a game ever needs another origin (e.g. a new CDN host), add it to the CSP `frame-src`/`img-src`/`connect-src` in `scripts/postbuild.mjs`.

## 6. Logo / brand
Logo = logo 5 "Neon Sign". Art in `brand/xpgames/5-neon-sign/`, neon exports + favicon set + OG image in `brand/xpgames/5-neon-sign/neon-final/` (`python build_neon_final.py` regenerates and copies into `public/` + `src/assets/`). Palette + logo swap point: `src/brand.ts`, `src/components/Logo.tsx`.

## 7. Origins hard-coded in games and workers (audit; nothing was edited)
Breaks without a change:
- `workers/dyefield-net/wrangler.toml:26` and `workers/last-circle-net/wrangler.toml:22` ALLOWED_ORIGINS: add `https://thexpgames.com,https://www.thexpgames.com` and redeploy both workers. Games are framed from the CDN origin so framed play probably already works; this is the safe fix for direct loads.
- `games/dyefield/runtime/src/stats/portal.ts:40-47` (allow-list + pages.dev regex): XP Games portal replies are dropped, so DYEFIELD career/stats treats the player as a guest. `games/dyefield/runtime/src/net/api.ts:396-401`: invite URL is null for unlisted embedders. Needs a DYEFIELD rebuild.
- `games/last-circle/runtime/3d/ffg_boot3d.js:68-71` sitelock list (only if self-hosted outside workers.dev).
Degrades only:
- `public/forgeflow-sdk.js:81` config URL on forgeflowgames.com (ads are off); six games load the SDK from forgeflowgames.com (aether-isles, blackridge, block-breaker, elysium-realms, poker, vector-storm).
- Invite links hard-coded to forgeflowgames.com: `games/blocktooth/src/online.ts:171`, `games/harpoon-pop/index.html:2615`, `games/last-circle/runtime/3d/royale/net.js:497`.
- `ffg_ratings.js` games read the portal's session key (ratings may not load under another embedder; unverified).
- Cosmetic: PGN `[Site]` headers, cosmic-coils menu, dyefield screens, vector-storm; `pipeline/deploy_game.py:509` cache purge only hits forgeflowgames.com.
Fine as is: the bridge (`src/lib/gameBridge.ts`) validates by iframe window and replies to the sender origin; the games CDN sends ACAO * and no frame restrictions.
Safe plan: do the two worker ALLOWED_ORIGINS edits now; fold the rest into each game's next normal rebuild (derive host from `location.origin`). Do not mass-edit published games.
