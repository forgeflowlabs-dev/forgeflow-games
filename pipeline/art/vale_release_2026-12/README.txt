VALE update release 2026.12.1 (prepared 2026-12-17, NOT deployed)

WHAT IT CHANGES
- Every match starts with a 15 s countdown: offline (practice, custom, bots) and online (quick, standard, ranked, co-op,
  BRIDGE, FRAY). Before: online always 5 s (the server and the online client passed no pregame, so the sim default 5 applied,
  RIFT's 30 was ignored online); offline RIFT 30 s, offline BRIDGE/FRAY 5 s.
- First-match hints start 1.5 s into the countdown instead of after it.
- Players still on the old release (catalog 2026.11.20, e.g. an open tab) keep the old 5 s online: the server keys the
  pregame by catalog version (the hub already runs one matchmaking core per catalog version), so old and new never mix.

BASE
- Source = forgeflow-games commit fa165115e (origin/claude/youthful-ramanujan-gdud5w = origin/vale-ship-2026.11.20 + the
  catalog version bump). A clean rebuild of it reproduces the live client byte for byte (all 10 JS/CSS/HTML files).
- source/        the full patched tree (games/vale + workers/vale-net); source.diff = the 7-file change vs fa165115e.
- cdn/vale/      the complete client + catalog folder for the CDN slug (same layout as the live slug).
- worker_bundle_dryrun/index.js  `wrangler deploy --dry-run` output of the patched worker (for review only).
- rollback/live_2026.11.20/      the live index.html, manifest.json and catalog as downloaded 2026-12-17.
- checks_probe_online_*.txt      the repo's online end-to-end probe (real server + lockstep clients), 38 PASS / 0 FAIL on
                                 the new catalog and on the old one.

FILES THAT ARE NEW OR CHANGED ON THE CDN (everything else in cdn/vale is byte-identical to live)
  vale/assets/index-CBPjRvxv.js   91783e91...
  vale/assets/hud-CtZOwfOt.js     d851c9db...
  vale/assets/render-BD9Xe9OC.js  4b3f8fdd...  (only its import of the new index chunk changed)
  vale/catalog/schema-1/2026.12.1/catalog.json  d33b6066...  (= live 2026.11.20 + pregame 15 on rift/bridge/fray + version)
  vale/catalog/manifest.json      af6412e1...  (points at 2026.12.1, history += 2026.12.1)
  vale/index.html                 2a1bb47d...  (loads index-CBPjRvxv.js)
  Same files for the vale-playtest slug (ship_pack.sh uploads both slugs).

DEPLOY ORDER (server first; each step is safe on its own)
 1. Upload the four immutable files (3 JS chunks + schema-1/2026.12.1/catalog.json) to vale/ and vale-playtest/.
    Content types: .js application/javascript, .json application/json. Nothing references them yet.
 2. Deploy the server: cd source/workers/vale-net && npm ci && npx wrangler deploy   (isimcha85 account).
    It plays 2026.11.20 matches exactly as today (5 s) and 2026.12.1 matches at 15 s. It reads the new catalog from R2,
    so step 1 must be done first. Check: curl https://vale-net.isimcha85.workers.dev/health -> ok:true.
    Note: this PC cannot deploy it as is: wrangler's saved isimcha85 login expired 2026-05-18 and the isimcha85 API
    token in api_config.json gets 403 on Workers scripts. Run `npx wrangler login` as isimcha85 first.
 3. Upload index.html, then catalog/manifest.json, to vale/ and vale-playtest/ (this is the switch).
 4. Verify: the CDN manifest says 2026.12.1; index.html loads index-CBPjRvxv.js; a practice match shows
    "The match begins in 0:15"; an online quick match shows 0:15 and plays past the bell; /health lists 2026.12.1.

ROLLBACK
 - Client: re-upload rollback/live_2026.11.20/index.html to vale/index.html and rollback/live_2026.11.20/manifest.json
   to vale/catalog/manifest.json (same for vale-playtest). The old chunks and old catalog were never removed.
 - Server: leave the new worker in place (it serves the old release exactly as before). If it must go:
   `npx wrangler rollback` to the previous version, but only after the client rollback, or 2026.12.1 players online would
   get 5 s on the server and 15 s on their client.

FIGHTER MODEL SWAP (Dunsom, Ardit, Lisvel) LATER, IN ONE STEP
  cd tools && python -I make_catalog.py --base ../cdn/vale/catalog --out <new empty dir> --version 2026.12.2 --swap fighter_swap_spec.template.json
  It copies each GLB as assets/<sha256-12>-<fighter>.glb, points fighters[].art.model (and the skins chosen in the spec)
  at it, applies the art overrides, writes the new catalog + manifest and checks every new ref has its file.
  Upload: the new assets, then schema-1/2026.12.2/catalog.json, then manifest.json. No client or server deploy needed.
  The spec's art values come from the pilot test catalog and must be confirmed against the final models. A dry run on
  today's build/ GLBs worked (catalog passes the game's own schema check) but those GLBs are 3.6-5.1 MB each, against
  0.36-0.57 MB for the ones the pilot test catalog uses.

LOCAL TEST COPY "DARKNESS" (pipeline/art/vale_meshy_pilot_2026-12/live/site)
  Not in the copy: the live CDN game goes just as dark in the same browser. The capture scripts use Playwright's own
  Chromium 145. In it the High/Medium graphics setting's ambient-occlusion pass (N8AO) turns every lit surface nearly
  black, on both the NVIDIA and the Intel GPU. Measured on the live CDN: tier high = dark, ?tier=low = lit, high with
  only AO off = lit, high with bloom off or shadows 1 = still dark. Current Edge 159 / Chrome 156 draw the same local
  copy lit at tier high with AO. Fix for the test scripts: launch a current browser, e.g.
  p.chromium.launch(channel="msedge", ...)  (tools/dark_probe.py has a CHANNEL option). Evidence in darkness_evidence/.
