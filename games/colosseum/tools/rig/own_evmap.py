# Critic lane helper: python own_evmap.py <live_log.json> <burst_dir> [types]
# Maps each sim event of the live log onto the burst frame drawn at that moment (via the log's
# wall-clock/sim-time sync rows and the screencast timestamps).
import sys, json, os, bisect
log = json.load(open(sys.argv[1]))
d = sys.argv[2]
types = sys.argv[3].split(',') if len(sys.argv) > 3 else None
meta = json.load(open(os.path.join(d, [f for f in os.listdir(d) if f.endswith('_meta.json')][0])))
ts = [m['ts'] for m in meta]
sync = log.get('sync', [])
st = [s[1] for s in sync]
def wall_of(t):
    i = bisect.bisect_left(st, t)
    i = min(max(i, 0), len(sync) - 1)
    return sync[i][0]
for e in log['ev']:
    if types and e['type'] not in types: continue
    w = wall_of(e['t'])
    if w < ts[0] - 0.05 or w > ts[-1] + 0.05: continue
    k = min(range(len(ts)), key=lambda j: abs(ts[j] - w))
    keep = {x: e[x] for x in ('id', 'attacker', 'target', 'move', 'kind', 'why', 'dmg', 'unp', 'step') if e.get(x) is not None}
    print(f"frame {k:3d}  t={e['t']:7.2f}  {e['type']:10s} {json.dumps(keep)}")
