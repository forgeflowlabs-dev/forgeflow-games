"""Cache-bust stamp for Thronedrift: rewrites index.html so EVERY runtime module loads as <path>?v=N.
Static `import ... from "./x.js"` cannot carry a query string, so the import map remaps each module URL;
boot.js itself is stamped on its <script> tag. Re-run after any runtime change that ships:
    python games/thronedrift/_tools/stamp_importmap.py 20
"""
import json, re, sys
from pathlib import Path
root = Path(__file__).resolve().parent.parent
v = sys.argv[1]
mods = sorted(p.relative_to(root).as_posix() for p in (root / "runtime").rglob("*.js") if p.name != "boot.js")
imports = {"three": "https://cdn.jsdelivr.net/npm/three@0.172.0/build/three.module.js",
           "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.172.0/examples/jsm/"}
for m in mods:
    imports["./" + m] = f"./{m}?v={v}"
html = (root / "index.html").read_text(encoding="utf-8")
html, n = re.subn(r'<script type="importmap">.*?</script>', lambda _: '<script type="importmap">\n' + json.dumps({"imports": imports}, indent=1) + "\n</script>", html, flags=re.S)
assert n == 1
html, n2 = re.subn(r'runtime/boot\.js\?v=\d+', f'runtime/boot.js?v={v}', html)
assert n2 == 1
(root / "index.html").write_text(html, encoding="utf-8", newline="\n")
print(f"stamped {len(mods)} modules + boot.js with v={v}")
