#!/usr/bin/env python
"""send commands to ond.py:  python s.py '{"c":"A","op":"js","code":"() => 1+1"}' [--wait 90]
   several: python s.py --seq '[{...},{...}]'   (results printed in order; stops at the first failure)"""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
_D = os.environ.get("DTAG", "")
CMDS = os.path.join(HERE, "cmds%s.txt" % _D)
RES = os.path.join(HERE, "res%s.log" % _D)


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
        time.sleep(0.25)
    return {"id": i, "ok": False, "err": "timeout waiting %ds" % secs}


def main():
    a = sys.argv[1:]
    secs = 90
    if "--wait" in a:
        k = a.index("--wait")
        secs = int(a[k + 1])
        del a[k:k + 2]
    cmds = json.loads(a[1]) if a and a[0] == "--seq" else [json.loads(a[0])]
    for c in cmds:
        i = send(c)
        r = wait(i, secs)
        print(json.dumps(r, default=str, ensure_ascii=False)[:3500])
        if not r.get("ok"):
            break


if __name__ == "__main__":
    main()
