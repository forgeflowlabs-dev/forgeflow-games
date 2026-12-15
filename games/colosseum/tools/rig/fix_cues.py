# python fix_cues.py <dir>...  (duel fix lane) the sounds fired on each frame that carries a
# hit / block / parry / kicked / react / dodge / swing event, and any cue fired twice on one frame.
import json, sys, collections
dup = collections.Counter(); per = collections.defaultdict(collections.Counter); n = collections.Counter()
for D in sys.argv[1:]:
    rows = json.load(open(D + "/rows.json"))["rows"]
    for r in rows:
        ev = [e["type"] + (":" + str(e.get("move") or e.get("kind") or "")) + (":leak" if e.get("leak") else "") for e in r["ev"] if e["type"] in ("hit", "block", "parry", "kicked", "react", "dodged", "dodge", "parry_miss", "guard_break", "cancel")]
        if not ev: continue
        key = "+".join(sorted(set(ev)))
        n[key] += 1
        c = collections.Counter(x for x in r.get("sfx", []) if not str(x).startswith("crowd"))
        for k, v in c.items():
            per[key][k] += v
            if v > 1: dup[(key, k)] += 1
for k in sorted(n): print(f"{n[k]:4d}  {k:60s} {dict(per[k])}")
print("DUPLICATES (same cue twice on one frame):", dict(dup) or "none")
