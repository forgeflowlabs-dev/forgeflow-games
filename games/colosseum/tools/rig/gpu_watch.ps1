# Per-second Intel-UHD 3D utilisation by process, as one line per second (all processes >= 1%).
param([int]$Count = 20)
for ($i = 0; $i -lt $Count; $i++) {
  $s = Get-Counter '\GPU Engine(*)\Utilization Percentage' -ErrorAction SilentlyContinue
  $agg = @{}
  foreach ($c in $s.CounterSamples) { if ($c.CookedValue -ge 1 -and $c.InstanceName -match 'pid_(\d+)_luid_0x00000000_0x000ed2b3_.*engtype_3d') { $k = $Matches[1]; $agg[$k] = [math]::Round(($agg[$k] + $c.CookedValue), 0) } }
  $line = (Get-Date -Format 'HH:mm:ss') + ' ' + (($agg.GetEnumerator() | Sort-Object Value -Descending | ForEach-Object { $pn = (Get-Process -Id ([int]$_.Key) -ErrorAction SilentlyContinue).ProcessName; "$pn/$($_.Key)=$($_.Value)" }) -join ' ')
  $line
}
