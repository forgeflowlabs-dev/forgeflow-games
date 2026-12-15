# pwsh -File ground_set.ps1 -Tag nvd -Query "" [-Bouts t1,v1,c1] [-Casts old,new]
# Photo + grounding set: for each cast and bout, a fresh page load (boot.mjs)
# then ground_probe.mjs (turtle persona, look at 3 s). Rig Chrome must be up.
param([string]$Tag = "nvd", [string]$Query = "", [string[]]$Bouts = @("t1", "v1", "c1"), [string[]]$Casts = @("old", "new"), [int]$Seconds = 16)
Set-Location $PSScriptRoot
foreach ($c in $Casts) {
  $q = @(); if ($Query) { $q += $Query }; if ($c -eq "new") { $q += "cast=new" }
  $url = "http://localhost:8788/games/colosseum/index.html" + $(if ($q.Count) { "?" + ($q -join "&") } else { "" })
  foreach ($b in $Bouts) {
    $label = "gset_${Tag}_${b}_$c"
    node boot.mjs "--url=$url" "--label=$label" | Select-String -Pattern '"exceptions": \[\]' -Quiet | ForEach-Object { if (-not $_) { Write-Output "[$label] BOOT EXCEPTIONS" } }
    $out = node ground_probe.mjs "--label=$label" "--bout=$b" "--seconds=$Seconds" "--looks=3" "--persona=turtle" 2>&1 | Out-String
    $j = Get-Content "shots/$label/ground_probe.json" -Raw -ErrorAction SilentlyContinue | ConvertFrom-Json
    if ($j) {
      $cv = ($j.looks | Where-Object { $_.castVsShade }).castVsShade
      Write-Output ("[{0}] tod {1} budget {2} feet inBand {3}% (n {4}, p05 {5}, p50 {6}, p95 {7}) cast/shade {8} (cast n {9}) redraws {10} errors {11}" -f $label, $j.meta.tod, $j.meta.budget, $j.feet.inBandPct, $j.feet.n, $j.feet.p05, $j.feet.p50, $j.feet.p95, $cv.castOverShade, $cv.patches.cast, $j.staticRedrawsDuringFight, $j.errors.Count)
    } else { Write-Output "[$label] probe failed: $($out.Substring(0, [Math]::Min(400, $out.Length)))" }
  }
}
