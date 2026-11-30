# Background GPU-contention log for the audit: one CSV row every ~2 s with the
# wall clock and the 3D-engine load of (a) the audit Chrome, (b) the owner's own
# Chrome, (c) everything else on the Intel adapter, (d) the NVIDIA adapter.
# Read-only performance counters. Stops after -Seconds.
param([int]$Seconds = 1800, [string]$Out = "gpu_log.csv")
"epoch_ms,audit_intel,owner_intel,other_intel,audit_nvidia,all_nvidia" | Set-Content -Path $Out -Encoding utf8
$end = (Get-Date).AddSeconds($Seconds)
while ((Get-Date) -lt $end) {
  $audit = @{}; $owner = @{}
  Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | ForEach-Object {
    if ($_.CommandLine -match 'scratchpad\\audit\\profiles|tools\\rig\\profiles') { $audit[[string]$_.ProcessId] = 1 } else { $owner[[string]$_.ProcessId] = 1 }
  }
  $s = Get-Counter '\GPU Engine(*)\Utilization Percentage' -SampleInterval 2 -MaxSamples 1 -ErrorAction SilentlyContinue
  $ai = 0; $oi = 0; $xi = 0; $an = 0; $nn = 0
  foreach ($c in $s.CounterSamples) {
    if ($c.CookedValue -le 0 -or $c.InstanceName -notmatch 'engtype_3d') { continue }
    if ($c.InstanceName -match 'pid_(\d+)_luid_(0x[0-9a-f]+_0x[0-9a-f]+)') {
      $pid_ = $Matches[1]; $luid = $Matches[2]
      if ($luid -like '*ed2b3') {
        if ($audit.ContainsKey($pid_)) { $ai += $c.CookedValue } elseif ($owner.ContainsKey($pid_)) { $oi += $c.CookedValue } else { $xi += $c.CookedValue }
      } elseif ($luid -like '*ed854') {
        $nn += $c.CookedValue
        if ($audit.ContainsKey($pid_)) { $an += $c.CookedValue }
      }
    }
  }
  $ms = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  "{0},{1:N1},{2:N1},{3:N1},{4:N1},{5:N1}" -f $ms, $ai, $oi, $xi, $an, $nn | Add-Content -Path $Out -Encoding utf8
}
