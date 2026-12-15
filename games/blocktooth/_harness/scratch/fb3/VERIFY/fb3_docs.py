# Build the fb3-only versions of CONTRACT.md / README.md = HEAD blob + the Verify lane's fb3 doc edits
# (the working copies also hold the p20 pacing workflow's uncommitted hunks, which are NOT part of the fb3 commit).
# usage: python fb3_docs.py <outdir>   -> writes <outdir>/_spec/CONTRACT.md and <outdir>/README.md
import subprocess, sys, os
BT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", ".."))
def head(p):
    return subprocess.run(['git', 'show', 'HEAD:games/blocktooth/' + p], cwd=BT, capture_output=True, check=True).stdout.decode('utf-8')
def work(p):
    return open(os.path.join(BT, p), encoding='utf-8', newline='').read()
def segs(p):
    # every changed region of the working copy that contains one of the fb3 markers is carried over verbatim
    import difflib
    a, b = head(p).splitlines(True), work(p).replace('\r\n', '\n').splitlines(True)
    out = []
    sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == 'equal':
            out.extend(a[i1:i2]); continue
        new = ''.join(b[j1:j2])
        if any(m in new for m in MARK):
            out.extend(b[j1:j2]); print(f'  {p}: fb3 hunk HEAD {i1+1}-{i2} -> {j2-j1} lines')
        else:
            out.extend(a[i1:i2])
    return ''.join(out)
MARK = ['owner feedback 3', 'raptor-cat', 'vine whip off the horns', '8 s cooldown', 'groundLife', '7 × wireDamage dps',
        'STATIC SHIELD of 4 %', 'within 45° of the heading']
outdir = sys.argv[1]
for p in ['_spec/CONTRACT.md', 'README.md']:
    s = segs(p)
    os.makedirs(os.path.dirname(os.path.join(outdir, p)) or outdir, exist_ok=True)
    open(os.path.join(outdir, p), 'w', encoding='utf-8', newline='\n').write(s)
