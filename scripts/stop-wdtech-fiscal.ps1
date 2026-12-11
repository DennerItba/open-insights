$ErrorActionPreference = 'SilentlyContinue'
$procs = Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'server\\index\.mjs' }
foreach ($p in $procs) {
  Stop-Process -Id $p.ProcessId -Force
}
Write-Output "Servidor local WDTECH Fiscal Manager encerrado."
