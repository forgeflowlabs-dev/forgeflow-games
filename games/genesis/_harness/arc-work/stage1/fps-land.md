# fps-land (ground, trees, shadows) — report, kept current
Cut off 2026-12-22, continued 2027-01-01. Nothing had to be redone; all edits were still in the tree.

## Before (null-GPU counts, Ultra 1686x963; `_harness/scratch/stage1/fps-land/cnt.mjs`, M triangles a frame)
| view | scene ground / trees / far trees | shadow ground / trees / far trees |
|---|---|---|
| land (babel, landing) | 2.54 / 0.62 / 1.99 | 7.75 / 2.32 / 7.94 |
| town (lookdev) | 1.93 / 2.01 / 1.80 | 5.61 / 5.50 / 7.19 |
| forest | 2.79 / 5.10 / 2.47 | 8.32 / 12.87 / 9.89 |
| city | 1.96 / 0.07 / 1.85 | 6.57 / 0.16 / 7.40 |

## 1a. Sea bed as a shadow caster — built, proof running
New `src/render/planet/shadowcull.ts`; `ChunkLOD.updateBounds/seenFloor/seenFloorNear/shadowCascade`, `Renderer.perCascade`.
Switches: `?bedcast=0` (bed casts again), `?shcull=0` (no swept-shadow test per cascade).
