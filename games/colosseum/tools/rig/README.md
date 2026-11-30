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

`boot.mjs` injects `recorder.js` before the page's own scripts; `play.mjs`, `analyze.mjs`
and `toggles.mjs` depend on it, so always load the page with `boot.mjs` first.
Tracing (`--trace`) slows frames: keep traced and timed runs separate.
Bouts started with the test hook leave the menu card on screen unless it is hidden;
that is a harness artefact, not a game bug.

Acceptance thresholds (P1-P4, L1-L2, T1-T3, A1-A6, V1) are in section 6 of
`deliverables/audits/colosseum-2026-11-29/Colosseum_Audit_2026-11-29.html`.
