"""Summarise a Chrome trace captured by the audit rig.

python trace_summary.py traces/<file>.json [--long=50] [--from=ms] [--to=ms]

Reports, for the game's renderer main thread and for the GPU process main
thread: how busy each was, the longest tasks and what ran inside them, GC
pauses, and the compositor's own count of presented vs dropped frames.
Times are milliseconds from the first event on the renderer main thread.
"""
import collections
import json
import sys

path = sys.argv[1]
opt = {a.split("=")[0].lstrip("-"): float(a.split("=")[1]) for a in sys.argv[2:] if "=" in a}
LONG = opt.get("long", 50.0)

with open(path, "r", encoding="utf-8") as f:
    data = json.load(f)
ev = data["traceEvents"] if isinstance(data, dict) else data

pname, tname = {}, {}
for e in ev:
    if e.get("ph") == "M":
        if e["name"] == "process_name":
            pname[e["pid"]] = e["args"].get("name")
        elif e["name"] == "thread_name":
            tname[(e["pid"], e["tid"])] = e["args"].get("name")

# The game's renderer = the renderer whose main thread did the most script work.
script = collections.Counter()
for e in ev:
    if e.get("ph") == "X" and e.get("name") in ("FunctionCall", "EvaluateScript", "v8.run", "RunTask") and tname.get((e["pid"], e["tid"])) == "CrRendererMain":
        script[(e["pid"], e["tid"])] += e.get("dur", 0)
if not script:
    print("no renderer main thread found"); sys.exit(0)
rmain = script.most_common(1)[0][0]
gmain = next((k for k, v in tname.items() if v == "CrGpuMain"), None)
vizc = next((k for k, v in tname.items() if v == "VizCompositorThread"), None)

t0 = min(e["ts"] for e in ev if e.get("ph") == "X" and (e["pid"], e["tid"]) == rmain)
FROM = opt.get("from", 0.0) * 1000 + t0
TO = opt.get("to", 1e12) * 1000 + t0
ms = lambda us: us / 1000.0


def thread_events(key):
    out = [e for e in ev if e.get("ph") == "X" and (e["pid"], e["tid"]) == key and FROM <= e["ts"] <= TO]
    out.sort(key=lambda e: (e["ts"], -e.get("dur", 0)))
    return out


def detail(e):
    a = e.get("args", {})
    d = a.get("data", a)
    bits = []
    for k in ("functionName", "url", "scriptName", "type", "name", "src_func", "task"):
        v = d.get(k) if isinstance(d, dict) else None
        if v:
            v = str(v)
            bits.append(v.split("/")[-1].split("?")[0][:48] if k in ("url", "scriptName") else v[:48])
    return " ".join(bits)


def busy_report(key, label, top_names=14, long_n=14):
    evs = thread_events(key)
    if not evs:
        print(f"[{label}] no events"); return
    tasks = [e for e in evs if e["name"] in ("RunTask", "ThreadControllerImpl::RunTask", "ThreadPool_RunTask")]
    span = ms(max(e["ts"] + e.get("dur", 0) for e in evs) - min(e["ts"] for e in evs))
    busy = ms(sum(e.get("dur", 0) for e in tasks))
    print(f"\n[{label}] span {span:.0f} ms, busy in tasks {busy:.0f} ms ({100*busy/max(span,1):.0f}%), tasks>{LONG:.0f}ms: {sum(1 for e in tasks if e.get('dur',0) > LONG*1000)}")
    # self-ish totals by event name (total duration, not exclusive)
    tot = collections.Counter(); cnt = collections.Counter()
    for e in evs:
        if e["name"] in ("RunTask", "ThreadControllerImpl::RunTask"):
            continue
        tot[e["name"]] += e.get("dur", 0); cnt[e["name"]] += 1
    print("  top event names by total duration:")
    for n, d in tot.most_common(top_names):
        print(f"    {ms(d):9.1f} ms  x{cnt[n]:<6d} {n}")
    longs = sorted([e for e in tasks if e.get("dur", 0) > LONG * 1000], key=lambda e: -e["dur"])[:long_n]
    print(f"  longest tasks (>{LONG:.0f} ms) and their biggest children:")
    for t in sorted(longs, key=lambda e: e["ts"]):
        kids = [e for e in evs if e is not t and t["ts"] <= e["ts"] and e["ts"] + e.get("dur", 0) <= t["ts"] + t["dur"] and e.get("dur", 0) > 3000 and e["name"] not in ("RunTask",)]
        kids.sort(key=lambda e: -e["dur"])
        seen, parts = set(), []
        for k in kids:
            tag = (k["name"] + " " + detail(k)).strip()
            if tag in seen:
                continue
            seen.add(tag); parts.append(f"{tag} {ms(k['dur']):.0f}")
            if len(parts) >= 7:
                break
        print(f"    t={ms(t['ts']-t0):8.0f}  {ms(t['dur']):7.0f} ms  | " + " ; ".join(parts))


print(f"trace: {path}  events: {len(ev)}  renderer main: pid {rmain[0]}  gpu main: {gmain}")
busy_report(rmain, "renderer main thread")
if gmain:
    busy_report(gmain, "GPU process main thread")

# Garbage collection on the renderer main thread
gc = [e for e in thread_events(rmain) if e["name"] in ("MinorGC", "MajorGC", "V8.GC_SCAVENGER", "V8.GC_MARK_COMPACTOR", "V8.GCScavenger", "V8.GCCompactor", "BlinkGC.AtomicPhase")]
by = collections.defaultdict(list)
for e in gc:
    by[e["name"]].append(ms(e.get("dur", 0)))
print("\n[GC on renderer main]")
for n, v in by.items():
    print(f"    {n}: n={len(v)} total={sum(v):.1f} ms max={max(v):.1f} ms")
if not by:
    print("    none recorded")

# Compositor frame accounting
names = collections.Counter(e["name"] for e in ev if FROM <= e.get("ts", 0) <= TO and e.get("name") in ("DroppedFrame", "DrawFrame", "BeginFrame", "BeginMainThreadFrame", "RequestMainThreadFrame", "ActivateLayerTree", "Commit", "NeedsBeginFrameChanged"))
print("\n[frame events] " + ", ".join(f"{k}={v}" for k, v in names.most_common()))
states = collections.Counter(); reasons = collections.Counter()
for e in ev:
    if e.get("name") == "PipelineReporter" and e.get("ph") in ("b", "B", "X") and FROM <= e.get("ts", 0) <= TO:
        a = e.get("args", {})
        c = a.get("chrome_frame_reporter") or (a.get("data") or {}).get("chrome_frame_reporter") or {}
        if c:
            states[c.get("state")] += 1
            if c.get("state") == "STATE_DROPPED":
                reasons[c.get("reason")] += 1
if states:
    print("[PipelineReporter] " + ", ".join(f"{k}={v}" for k, v in states.items()) + ("  dropped by reason: " + ", ".join(f"{k}={v}" for k, v in reasons.items()) if reasons else ""))

# Presentation cadence as the display compositor saw it
swaps = sorted(e["ts"] for e in ev if e.get("ph") in ("X", "I", "i", "B") and e.get("name") in ("Display::DrawAndSwap",) and FROM <= e["ts"] <= TO)
if len(swaps) > 5:
    d = sorted(ms(b - a) for a, b in zip(swaps, swaps[1:]))
    q = lambda p: d[min(len(d) - 1, int(p * len(d)))]
    print(f"[Display::DrawAndSwap] n={len(swaps)} interval median={q(.5):.1f} p95={q(.95):.1f} p99={q(.99):.1f} max={d[-1]:.1f} ms")
