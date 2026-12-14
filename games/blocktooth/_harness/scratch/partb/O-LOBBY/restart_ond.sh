#!/bin/bash
# restart the multi-client daemon (own vite on :5911 must be up)
cd "$(dirname "$0")"
python s.py '{"op":"quit"}' --wait 20 > /dev/null 2>&1
sleep 4
pid=$(powershell -NoProfile -Command "(Get-CimInstance Win32_Process | Where-Object { \$_.CommandLine -like '*ond.py*' -and \$_.Name -eq 'python.exe' }).ProcessId")
[ -n "$pid" ] && taskkill //PID $pid //T //F > /dev/null 2>&1
: > cmds.txt
(nohup python -u ond.py --base http://localhost:${PORT:-5911}/ --headless --angle vulkan > ond.log 2>&1 &)
sleep 5
tail -n 1 ond.log
