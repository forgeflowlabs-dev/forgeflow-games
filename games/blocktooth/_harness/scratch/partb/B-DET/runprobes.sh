#!/bin/sh
# usage: runprobes.sh <tree-dir> <out-dir> <par> "<probe args>" ["<probe args>" ...]
# each arg item: "<name>|<script> <args...>"  -> runs `node <script> <args>` in <tree-dir>, log to <out-dir>/<name>.log
TREE="$1"; OUT="$2"; PAR="$3"; shift 3
mkdir -p "$OUT"
for item in "$@"; do printf '%s\n' "$item"; done | xargs -P "$PAR" -I{} sh -c '
  item="$1"; name="${item%%|*}"; cmd="${item#*|}"
  cd "$2" || exit 9
  start=$(date +%s)
  node $cmd > "$3/$name.log" 2>&1
  rc=$?
  echo "$name rc=$rc $(( $(date +%s) - start ))s" >> "$3/_rc.txt"
' _ {} "$TREE" "$OUT"
echo done >> "$OUT/_rc.txt"
