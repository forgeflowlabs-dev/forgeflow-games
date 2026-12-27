# -*- coding: utf-8 -*-
"""play_rig.py PORT CDPPORT [hi|lo] [query] -- serve the repo root and keep ONE
Chrome open on the game, on the NVIDIA GPU ("hi", ~48 fps) or the Intel chip the
owner's own Chrome uses ("lo"). Drive it from short scripts with Playwright's
connect_over_cdp("http://127.0.0.1:CDPPORT"), so no probe pays for a reboot.
Before 2026-12-26 the probes ran without --force_high_performance_gpu, at 0.3-4 fps.
Title menu: query "?menu=1"; all spells and no level gates: "?test".
Stops (server and browser) when _harness/rig_<CDPPORT>.stop appears."""
import subprocess, sys, tempfile, time
from pathlib import Path
port, cdp = sys.argv[1], sys.argv[2]
gpu = sys.argv[3] if len(sys.argv) > 3 else "hi"
q = sys.argv[4] if len(sys.argv) > 4 else ""
# No window by default: a desktop window stops getting frames (0 fps, idle GPU) when
# the screen sleeps. Headless Chrome runs its own frame clock on the same GPU.
window = "window" in sys.argv[5:]
here = Path(__file__).parent
srv = subprocess.Popen([sys.executable, str(here / "qa_server.py"), port])
stop = here / ("rig_%s.stop" % cdp)
stop.unlink(missing_ok=True)
prof = Path(tempfile.gettempdir()) / ("dw_rig_%s" % cdp)
exe = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
args = [exe, "--remote-debugging-port=" + cdp, "--user-data-dir=" + str(prof), "--no-first-run",
        "--no-default-browser-check", "--ignore-gpu-blocklist", "--use-angle=d3d11", "--mute-audio",
        "--disable-features=CalculateNativeWinOcclusion", "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding", "--window-size=1296,860"]
if not window:
    args.append("--headless=new")
if gpu == "hi":
    args.append("--force_high_performance_gpu")
args.append("http://127.0.0.1:%s/games/driftwake/index.html%s" % (port, q))
p = subprocess.Popen(args)
print("chrome pid", p.pid, flush=True)
while p.poll() is None and not stop.exists():
    time.sleep(1)
p.terminate()
srv.terminate()
