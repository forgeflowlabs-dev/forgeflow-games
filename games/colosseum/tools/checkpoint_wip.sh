#!/usr/bin/env bash
# Lead-only. Snapshot the in-flight (uncommitted) Colosseum lane work onto the
# branch wip/colosseum-upgrade WITHOUT touching master, the real index or the
# working tree, so nothing a lane has written is lost if the machine or the
# session dies. Uses a throwaway index; stacks on the previous wip tip so pushes
# fast-forward. Never force-pushes.
#
#   bash games/colosseum/tools/checkpoint_wip.sh ["note"]      (run from the repo root)
#
# Only lane-owned paths are added. The big untracked source drops under tools/
# (mixamo_meshes, mixamo_upload, mixamo_outbox, mixamo_reports) and the old
# 2026-10-12 uncommitted files (beasts, _decomp, mounts, game_controls.js,
# index.html) are deliberately left out.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
G=games/colosseum
BR=refs/heads/wip/colosseum-upgrade
export GIT_INDEX_FILE="$(mktemp -u)"
trap 'rm -f "$GIT_INDEX_FILE"' EXIT
git read-tree HEAD
for p in runtime _spec tools/cast tools/rig assets/cast assets/props/helmets assets/crowd assets/arena assets/vfx assets/ui; do
  [ -e "$G/$p" ] && git add -A "$G/$p" 2>/dev/null || true
done
git add -A "$G"/tools/*.mjs "$G"/tools/*.py "$G"/tools/*.sh 2>/dev/null || true
tree=$(git write-tree)
if [ "$tree" = "$(git rev-parse HEAD^{tree})" ]; then echo "checkpoint: nothing in flight"; exit 0; fi
parent=$(git rev-parse -q --verify "$BR" || git rev-parse HEAD)
if [ "$(git rev-parse "$parent^{tree}")" = "$tree" ]; then echo "checkpoint: unchanged since last snapshot ($parent)"; exit 0; fi
msg="wip checkpoint: colosseum lanes in flight on $(git rev-parse --short HEAD) — ${1:-no note}"
if git merge-base --is-ancestor HEAD "$parent" 2>/dev/null || [ "$parent" = "$(git rev-parse HEAD)" ]; then
  commit=$(git commit-tree "$tree" -p "$parent" -m "$msg")
else
  commit=$(git commit-tree "$tree" -p "$parent" -p "$(git rev-parse HEAD)" -m "$msg")
fi
git update-ref "$BR" "$commit"
echo "checkpoint: $commit -> wip/colosseum-upgrade"
git diff --stat HEAD "$commit" -- "$G" | tail -1
