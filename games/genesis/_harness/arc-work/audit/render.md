# render lane notes (audit 2026-12-22)
- Read: PERF.md s19-s28, MAC-ROUND21/22 full reports, renderer.ts, lights.ts, chunks.ts, vegetation.ts, ocean.ts.
- TRACED: chunks.updateBounds hMax includes waterLevel, hMin = sea bed; groundFloorNear = deepest bed -> every sea patch looks a
  ~120 m tall shadow caster -> no cascade culls it. fartrees shadow 7.95M / scene 1.99M = 4.0 = every far tree in all 4 cascades.
- TRACED: no view-frustum culling for trees / far trees / cover (frustumCulled=false, buckets by distance band only).
- TRACED: water sheet draws the SAME patch geometry as the terrain (WATER_SHARE), 1216 tris a patch incl. 192 skirt tris.
- REPORTED (MAC-ROUND8/10): revz=1 was SLOWER on the M5 in 3 of 3 pairs (467-485 vs 717-767 ms) and zpre=1&revz=1 667 vs 550-566. PERF.md
  s27 says "never timed on the Mac": wrong. Those runs were with the old live terrain shader; re-bench, do not count on it.
- TRACED: terrain vertex = 45 floats = 180 B in 13 separate attributes; the shadow twin still reads 132 B + ~30 texelFetch a vertex.
- TRACED: bench.ts focus default is off (bfocus=1 turns it on); BENCH.md table is stale there.
- TRACED: buildings are culled per instance per pass (bldbatch.prepareDraws); people / animals / roads / trees / cover are not.
