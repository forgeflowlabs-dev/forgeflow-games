#!/usr/bin/env python
"""Send one command to vsd.py and wait for its result:  python send.py '{"op":"js","code":"() => 1+1"}' [--wait 90]
Several commands can be sent in one go with --seq '[{...},{...}]' (results printed in order)."""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
CMDS = os.path.join(HERE, "cmds.txt")
RES = os.path.join(HERE, "res.log")


def next_id():
    try:
        return len(open(CMDS, encoding="utf-8").read().splitlines()) + 1
    except Exception:
        return 1


def send(cmd):
    cmd = dict(cmd)
    cmd["id"] = next_id()
    with open(CMDS, "a", encoding="utf-8") as f:
        f.write(json.dumps(cmd) + "\n")
    return cmd["id"]


def wait(i, secs):
    t0 = time.time()
    while time.time() - t0 < secs:
        try:
            for ln in open(RES, encoding="utf-8").read().splitlines():
                if not ln.strip():
                    continue
                r = json.loads(ln)
                if r.get("id") == i:
                    return r
        except Exception:
            pass
        time.sleep(0.3)
    return {"id": i, "ok": False, "err": "timeout waiting %ds" % secs}


def main():
    a = sys.argv[1:]
    secs = 90
    if "--wait" in a:
        k = a.index("--wait")
        secs = int(a[k + 1])
        del a[k:k + 2]
    if a and a[0] == "--seq":
        cmds = json.loads(a[1])
    else:
        cmds = [json.loads(a[0])]
    for c in cmds:
        i = send(c)
        r = wait(i, secs)
        print(json.dumps(r, default=str)[:3000])
        if not r.get("ok"):
            break


if __name__ == "__main__":
    main()
