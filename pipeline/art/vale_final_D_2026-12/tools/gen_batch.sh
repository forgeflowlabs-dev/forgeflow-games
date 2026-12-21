#!/bin/bash
# portraits + splashes for every look (one call each); icons come after the base portraits are chosen.
cd "$(dirname "$0")/.."; export PYTHONIOENCODING=utf-8
for l in ${@:-vashil_base vashil_chalkline vashil_first_bell tunlan_base tunlan_noon_fair tunlan_lamplit rishal_base rishal_chalkline rishal_lamplit}; do
  for k in portrait splash; do
    [ "$l" = rishal_base ] && [ "$k" = portrait ] && continue
    python -I tools/gen_pic.py $l $k 2>&1 | tail -1
  done
done
