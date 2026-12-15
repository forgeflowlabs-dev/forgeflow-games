import sys, os, time, argparse
sys.path.insert(0, "_harness")
from common import Session, add_common_args
ap = argparse.ArgumentParser(); add_common_args(ap)
args = ap.parse_args(["--base", "https://forgeflow-games-cdn.isimcha85.workers.dev/blocktooth/index.html", "--no-serve", "--headless"])
s = Session(args, "deploy_title"); s.start()
try:
    s.goto(args.base, timeout_s=180)
    print("bt", s.wait_bt(300))
    t0 = time.time(); seen = []
    while time.time() - t0 < 60:
        sc = s.screen()
        if sc not in seen: seen.append(sc); print("screen", round(time.time()-t0,1), sc)
        if sc and sc not in ("boot", "loading", None) and time.time() - t0 > 8: break
        time.sleep(0.5)
    time.sleep(3)
    print("final screen", s.screen())
    s.screenshot("_harness/scratch/cmp/Deploy/live/title.png")
    print("console errors", [c for c in s.console if c[0] == "error"], "page errors", s.page_errors, "failed", s.failed)
finally:
    s.close()
