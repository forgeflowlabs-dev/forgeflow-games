# Colosseum measuring rig (real Chrome, real GPU path)

Built for the 2026-11-29 audit. Drives a SEPARATE Chrome (throwaway profile under
`profiles/`, debugging port 9333) over the DevTools protocol. Node 22 built-ins only.
Never attach to, close or kill the owner's own Chrome. One rig Chrome at a time.

The owner's PC draws Chrome on the Intel UHD chip by default and its only display runs
at 50 Hz (one refresh = 20 ms). `--force_high_performance_gpu` moves the rig Chrome to
the NVIDIA card. Another program using the Intel chip (the owner's Chrome in front,
Blender) inflates frame times: check with `gpu_sample.ps1` before trusting a number.

Local build: `python forgeflow-games/serve_nocache.py 8788` serves the repo, so the
working tree is at `http://localhost:8788/games/colosseum/index.html`.
Live build: `https://forgeflow-games-cdn.isimcha85.workers.dev/colosseum/index.html`.

| Step | Command (run from this folder) |
|---|---|
| Start Chrome (Intel path) | `node launch.mjs <profile>` — prints the GPU it really got |
| Start Chrome (NVIDIA path) | `node launch.mjs <profile> --force_high_performance_gpu` |
| Load the game, time the boot | `node boot.mjs --url=<url> --label=<name> [--clear] [--trace]` → `runs/<name>_boot.json` |
| Play a bout by real clicks | `node play.mjs --label=<name> --clicks="Begin|Enter the Arena|First Sand" --seconds=90` → `runs/<name>_play.json` |
| Play a ladder bout by id | `node play.mjs --label=<name> --bout=<id> --seconds=90` (test hook; hide the menu first: `node ev.mjs "__FFG3D__.__test.menu('none')"`) |
| Frame report | `node analyze.mjs runs/<name>_play.json` (median/p95/p99, CPU work, GPU ms, sim steps per frame, resolution changes) |
| GPU cost by feature | `node toggles.mjs --label=<name> --scene=title` |
| Input latency | `node latency.mjs --label=<name> --clicks="..."` |
| Animation/camera probes | `node verify.mjs` → `runs/verify.json` |
| Photograph real play | `node watch.mjs --label=<name> --clicks="..." --n=10 --interval=1500` → `shots/<name>/` |
| One screenshot | `node shot.mjs <out.jpg>` |
| Evaluate in the page | `node ev.mjs "<js>"` |
| GPU load per process | `pwsh -File gpu_sample.ps1` |
| Close the rig Chrome | `node close.mjs` |

### Is the Intel chip itself slow right now? (added 2026-11-30, perf7 lane)

The Intel UHD's throughput on this PC swings 10-50x within seconds: other agents' rig
Chromes rendering on it (kit / beasts / r1bacc lanes measured at 45-90 % of the chip) and
sustained CPU load (shared package power; an IDLE-priority CPU burn alone collapses it
after ~7 s) both do it, and in that state EVERY scene collapses, title included, while
the recorder's GPU timer can still read ~13-20 ms. Check before trusting any number:

| Step | Command |
|---|---|
| GPU speed index (fixed synthetic load, separate context) | `node ev.mjs @gpu_index.js` then `node tl.mjs` or `node ev.mjs "__GI__.timeline(10)"` → per second `frameMed/gpuTimerMed/indexMs`; idle chip ≈ 4-6 ms, reject a run above ~12 |
| Per-second monitor through a bout | `node mon.mjs --mode=new|old --bout=c3 --seconds=60` |
| Fight-window line of a play run | `node fightrep.mjs runs/<label>_play.json` |
| Old/new cast bouts alternated in one page | `sh bouts_ab.sh <label> c3 new old new old` |
| Held-still scrum + switches | `node scrum.mjs setup --bout=c3 --pause`, SETUP of `conf_scrum.mjs`, then `node ev.mjs @alt.js; node ev.mjs @alt_scrum_v.js; node alt_print.mjs` (in-page rapid interleave) |
| Per-frame GL traffic / pass times | `pass_probe.js` (via `scrum.mjs measure [--finish]`), drained per-pass cost `sync_cost.js` |
| Controlled contention / heat | `contender.mjs start|on|off|stop` (own Chrome on 9339, `gpu_load.html`), `cpuload.mjs --threads=N --seconds=S [--idle]`, `cpu_ab.sh` |
| Per-second Intel load by process | `pwsh -File gpu_watch.ps1 -Count 20` |

`boot.mjs` injects `recorder.js` before the page's own scripts; `play.mjs`, `analyze.mjs`
and `toggles.mjs` depend on it, so always load the page with `boot.mjs` first.
Tracing (`--trace`) slows frames: keep traced and timed runs separate.
Bouts started with the test hook leave the menu card on screen unless it is hidden;
that is a harness artefact, not a game bug.

Acceptance thresholds (P1-P4, L1-L2, T1-T3, A1-A6, V1) are in section 6 of
`deliverables/audits/colosseum-2026-11-29/Colosseum_Audit_2026-11-29.html`.
