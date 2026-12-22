# LANE boot — working notes (audit 2026-12-22, HEAD 6a784da2, dist/ stamped 6a784da2 built 17:09Z)
## Facts so far
- LIVE: /genesis/ on the CDN = 404 (not published). The friend / owner play /genesis-preview/ = build 31d84347+dirty of 2026-11-20:
  no bootc, no gpu notice (grep of the live bundle). Served zstd (3.31 MB js -> 1.06 MB) but `no-store`: workers/games-cdn
  IMMUTABLE_HASHED_GAMES has "genesis", not "genesis-preview" -> every visit re-downloads everything.
- No webglcontextlost handler in src/ except benchpanel. three's own handler preventDefault()s.
- fatal card: stack trace + "Begin again" only. Lane G items 1, 2, 3, 5 not built; 4 partly; 6 partly (cdn.mjs).
- quality.ts GPU_PROBE (ms/MP, pick) is written, never read anywhere: not in Settings, not in the perf report.
- gpuclass: Arc iGPU (Core Ultra) -> ok; "Radeon 780M/890M Graphics" -> unknown = no notice.
- MDN compat: Firefox has no KHR_parallel_shader_compile, no WEBGL_multi_draw, no EXT_conservative_depth.
- saves: one 'auto' slot for all worlds; SaveStore.tx resolves on request.success, not transaction complete.
- boot.ts: without the extension `poll` re-arms an 8 ms timer for the whole session (check() never empties pending).
Probes: _harness/scratch/audit/boot/{fail.mjs,save.ts}, loadtime/boot-probe.mjs on dist (port 5222)
- MEASURED (boot-probe on dist, ?quality=ultra, KHR_parallel emulated at 20 us/char on 4 threads, barren, new player): 179 programs,
  6.75 M chars fragment + 3.03 M vertex = 9.8 M; 47 programs over 80 k chars = 5.7 M. The first world picture needs 36 programs / 0.80 M;
  the boot card then waits for the other 143 (cap 30 s). 0 synchronous waits on unfinished programs, 0 links after playable. Bar text
  "34 of 36" -> "179 of 179": total grows, bar already at 98 %.
- Pixels: ultra maxDpr 2 = 4K stays 8.29 MP; High (1.5) too at 150 % scaling. Model from Mac: 23 ms + 75.5 ms x MP/1.62.
- MEASURED (node, save.ts, box under load 15+, times are upper bounds): save MB / save ms / load ms:
  barren 12.3 / 99 / 432; 2 d 14.4 / 142 / 597 | babel 14.6 -> 9 d 31.7 / 167-257 / 477 | twoworlds 21.2 -> 4 d 36.8 / 205-261 / 567
  | system 39.9 -> 2.4 d 60.9 / 723-789 / 1241. World made: barren 5.5 s, babel 16.0 s, twoworlds 20.1 s, system 46.6 s. The rewind ring
  (saved with the world) is 11-15 MB of it plus a raw copy.
- CI (.github/workflows/genesis-check.yml): GitHub API: 18 runs ever, 16 failure + 2 cancelled, 0 success, last 2026-11-15T13:32Z. Today it triggers on
  push to `main`; the default branch is `master` and there is no `main`. games/genesis is not on master at all (0 files; 554 commits on the
  work branch only). So nothing checks a push or a deploy. Last failure: tsc in a clean checkout, _harness/arc-work/perf-golden.ts absolute imports.
  timeout-minutes 30; the gate took 76 min on this (loaded, 3-slot) box: 1059 pass, 2 skipped.
- fail.mjs part 1 (dist, SwiftShader, no KHR_parallel): FCP 640 ms; 160 programs left pending in the trace, 8 ms timer re-arms (7 in 10 s
  at 0.2 fps); resize 640x360 -> 1280x720 -> back: canvas follows, no errors. Title music + stingers are fetched only after playable.
- FAIL runs (fail2.mjs on dist, SwiftShader, ?quality=low), images in _harness/scratch/audit/boot/f*.png:
  * WEBGL_lose_context: 12 s later black canvas, HUD live, clock runs (tick 121 -> 136), page draws at 60 fps into nothing, no card, no toast,
    console empty (f3-lost.png). restoreContext: stars come back, the PLANET does not (f4-restored.png): shaders fail
    "'GL_EXT_conservative_depth' ..." because zcons.ts:120 enables the extension once; 256+ "useProgram: program not valid".
  * sim worker closed: 20 s later tick still creeps (158.2 -> 160.4 interpolation), no card, no toast; a command gets no answer in 10 s (f5-worker.png).
  * worker throws: fatal card = raw error + "Begin again" (reload), nothing about the autosave (f6-fatal.png).
  * bundle blocked: 5 s -> still "Lighting the star…"; 62 s -> "src/main.ts never ran (60 s). Is the dev server up? Run: npm install && npm run dev"
    shown to the player (f7-nobundle.png; the string is in dist/index.html).
  * new world seed 222: its first autosave replaced seed 111's 'auto' record; only the hand-made quicksave of 111 survived.
  * quicksave 4 s here; CDP quota override did not take (quota stayed 10 GB): full-disk case NOT tested.
- Gate log: 1059 pass / 0 fail / 2 skipped.
