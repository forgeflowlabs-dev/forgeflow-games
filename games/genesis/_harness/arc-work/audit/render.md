# render lane notes (audit 2026-12-22)
- Read: PERF.md s19-s28, MAC-ROUND21/22 full reports, renderer.ts, lights.ts, chunks.ts, vegetation.ts, ocean.ts.
- TRACED: chunks.updateBounds hMax includes waterLevel, hMin = sea bed; groundFloorNear = deepest bed -> every sea patch looks a
  ~120 m tall shadow caster -> no cascade culls it. fartrees shadow 7.95M / scene 1.99M = 4.0 = every far tree in all 4 cascades.
- TRACED: no view-frustum culling for trees / far trees / cover (frustumCulled=false, buckets by distance band only).
- TRACED: water sheet draws the SAME patch geometry as the terrain (WATER_SHARE), 1216 tris a patch incl. 192 skirt tris.
