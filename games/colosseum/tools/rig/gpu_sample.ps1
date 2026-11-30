# Per-process GPU load, averaged over a few seconds. Read-only performance counters.
# usage: pwsh -File gpu_sample.ps1 [-Samples 4] [-Interval 2] [-Tag label]
param([int]$Samples = 4, [int]$Interval = 2, [string]$Tag = "")
$s = Get-Counter '\GPU Engine(*)\Utilization Percentage' -SampleInterval $Interval -MaxSamples $Samples -ErrorAction SilentlyContinue
$agg = @{}
foreach ($smp in $s) {
  foreach ($c in $smp.CounterSamples) {
    if ($c.CookedValue -gt 0.2 -and $c.InstanceName -match 'pid_(\d+)_luid_(0x[0-9a-f]+_0x[0-9a-f]+)_phys_(\d+)_eng_(\d+)_engtype_(\w+)') {
      $k = "$($Matches[1])|$($Matches[2])|$($Matches[5])"
      if (-not $agg.ContainsKey($k)) { $agg[$k] = 0 }
      $agg[$k] += $c.CookedValue / $Samples
    }
  }
}
$audit = @{}; $owner = @{}
Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | ForEach-Object {
  if ($_.CommandLine -match 'scratchpad\\audit\\profiles|tools\\rig\\profiles') { $audit[[string]$_.ProcessId] = 1 } else { $owner[[string]$_.ProcessId] = 1 }
}
$rows = foreach ($k in $agg.Keys) {
  $p = $k.Split('|')
  $proc = Get-Process -Id ([int]$p[0]) -ErrorAction SilentlyContinue
  $who = if ($audit.ContainsKey($p[0])) { 'AUDIT chrome' } elseif ($owner.ContainsKey($p[0])) { 'OWNER chrome' } elseif ($proc) { $proc.ProcessName } else { '?' }
  $ad = switch -Wildcard ($p[1]) { '*ed2b3' { 'Intel UHD' } '*ed854' { 'NVIDIA A2000' } default { $p[1] } }
  [pscustomobject]@{ Who = $who; Pid = $p[0]; Adapter = $ad; Engine = $p[2]; UtilPct = [math]::Round($agg[$k], 1) }
}
"[$Tag] GPU load by process (avg of $Samples x ${Interval}s):"
$rows | Where-Object { $_.UtilPct -ge 0.5 } | Sort-Object UtilPct -Descending | Select-Object -First 10 | Format-Table -AutoSize | Out-String -Width 160
