# pwsh -File ab_ground.ps1 -Tag intel -Rounds 2 [-Url ...]
# Grounding lane A/B in duels: alternates BEFORE (this lane's changes served
# out by serve_before_ground.mjs) and AFTER (the working tree) loads of the
# same page in the rig Chrome already running on port 9333, each followed by
# an 80 s duel by real clicks and analyze.mjs. Writes runs/gsab_<tag>_<B|A><n>_*.json
param([string]$Tag = "intel", [int]$Rounds = 2, [string]$Url = "http://localhost:8788/games/colosseum/index.html")
$ErrorActionPreference = "Continue"
Set-Location $PSScriptRoot
for ($i = 1; $i -le $Rounds; $i++) {
  foreach ($v in @("B", "A")) {
    $label = "gsab_${Tag}_$v$i"
    if ($v -eq "B") {
      $job = Start-Job -ScriptBlock { param($d) Set-Location $d; node serve_before_ground.mjs --seconds=90 } -ArgumentList $PSScriptRoot
      Start-Sleep -Seconds 2
    }
    node boot.mjs "--url=$Url" "--label=$label" | Out-Null
    if ($v -eq "B") { Receive-Job $job -Wait | Write-Output; Remove-Job $job }
    $has = node ev.mjs "typeof __FFG3D__.grounding"
    Write-Output "[$label] grounding: $has"
    node play.mjs "--label=$label" "--clicks=Continue/Begin|Enter the Arena|First Sand" --seconds=80 | Out-Null
    Write-Output "=== $label ==="
    node analyze.mjs "runs/${label}_play.json" | Out-File -Encoding utf8 "runs/${label}_analyze.txt"
    node -e "const t=require('fs').readFileSync('runs/${label}_analyze.txt','utf8');const j=JSON.parse(t.slice(t.indexOf('{'),t.lastIndexOf('}')+1));console.log(JSON.stringify({frame:j.frameInterval&&{med:j.frameInterval.median,p95:j.frameInterval.p95},gpu:j.gpuFrameMs&&{med:j.gpuFrameMs.median,p90:j.gpuFrameMs.p90},cpu:j.cpuFrameWorkMs&&j.cpuFrameWorkMs.median,over50:j.pctTimeInFramesOver50ms}))"
    Get-Content "runs/${label}_analyze.txt" | Select-String -Pattern "resolution scale" | ForEach-Object { $_.Line }
  }
}
