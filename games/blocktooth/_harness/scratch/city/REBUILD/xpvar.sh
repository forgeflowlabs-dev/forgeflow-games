#!/bin/bash
# usage: xpvar.sh <name> <late>  -- repo citysim (rb2c) + HEAD citygen + XP_STRETCH.late override
N=$1; ./mktree.sh $N >/dev/null; cp trees/base/src/city/citygen.ts trees/$N/src/city/citygen.ts
sed -i -e "s/late: 0.03, lateFrom/late: $2, lateFrom/" trees/$N/src/core/config.ts
grep -n "^export const XP_STRETCH" trees/$N/src/core/config.ts
./runset.sh $N out_$N fresh >/dev/null 2>&1; node sum.cjs out_$N
