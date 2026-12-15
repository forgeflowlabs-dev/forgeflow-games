#!/bin/bash
# copy lane B's four owned files from the live tree into the HEAD snapshot (stable measurement base)
R="/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
S="/c/Users/TestRun/AppData/Local/Temp/claude/C--Users-TestRun-Claude-Claw/90494ede-f2e5-4eca-90f6-c7876a4b3b71/scratchpad/bsnap"
for f in src/ai/bosses/stencil1.ts src/ai/bosses/cordon2.ts src/ai/bosses/switchboard5.ts src/data/bosses.ts; do cp "$R/$f" "$S/$f"; done
