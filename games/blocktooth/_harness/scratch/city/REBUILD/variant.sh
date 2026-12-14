#!/bin/bash
# usage: variant.sh <name> TARGET FULL CREWS DISPATCH SCAFFOLD "FLOORS"
N=$1; ./mktree.sh $N >/dev/null; cp trees/base/src/city/citygen.ts trees/$N/src/city/citygen.ts
F=trees/$N/src/city/citysim.ts
sed -i -e "s/^export const REBUILD_TARGET = .*/export const REBUILD_TARGET = $2;/" \
 -e "s/^export const REBUILD_DEFICIT_FULL = .*/export const REBUILD_DEFICIT_FULL = $3;/" \
 -e "s/^export const REBUILD_MAX_CREWS = .*/export const REBUILD_MAX_CREWS = $4;/" \
 -e "s/^const REBUILD_DISPATCH_PER_S = .*/const REBUILD_DISPATCH_PER_S = $5;/" \
 -e "s/^export const REBUILD_SCAFFOLD_S = .*/export const REBUILD_SCAFFOLD_S = $6;/" \
 -e "s/^export const REBUILD_FLOOR_S: readonly number\[\] = .*/export const REBUILD_FLOOR_S: readonly number[] = [$7];/" $F
grep -n "^export const REBUILD\|^const REBUILD" $F
./runset.sh $N out_$N fresh >/dev/null 2>&1; node sum.cjs out_$N
