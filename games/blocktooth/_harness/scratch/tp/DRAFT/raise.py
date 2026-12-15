# One-number maxStacks edits (DRAFT lane). Idempotent: checks the old value, touches only the 5th arg of U(...).
import re, sys, json
RAISE = json.load(open(__file__.replace('raise.py', 'raise.json'), encoding='utf-8'))
Q = "(?:'[^'\\n]*'|\"[^\"\\n]*\")"
for path in ['src/data/upgrades.ts', 'src/data/upgrades_v2.ts']:
    s = open(path, encoding='utf-8', newline='').read()
    for cid, (old, new) in RAISE.items():
        pat = re.compile(r"U\('" + re.escape(cid) + r"', " + Q + r", '(?:common|rare|epic|legendary)', (\d+),")
        m = pat.search(s)
        if not m:
            continue
        cur = int(m.group(1))
        if cur == new:
            continue
        if cur != old:
            print('UNEXPECTED', cid, cur)
            sys.exit(1)
        s = s[:m.start(1)] + str(new) + s[m.end(1):]
        print(path, cid, old, '->', new)
    open(path, 'w', encoding='utf-8', newline='').write(s)
