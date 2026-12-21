#!/bin/bash
# first pass: every look x portrait+splash, tag a (skips files that exist). log: logs/gen_all.txt
cd "$(dirname "$0")/.."
for f in kemdo nurrow odrum ulkro; do for l in base highrim long_evening noon_fair shadeprint; do
  look=${f}_$l; grep -q "\"$look\"" tools/gen.py || continue
  for k in portrait splash; do
    ls work/gen/${look}_${k}_*.png >/dev/null 2>&1 && continue
    python -I tools/gen.py $look $k a 2>&1 | tail -1
  done; done; done
echo ALLDONE
