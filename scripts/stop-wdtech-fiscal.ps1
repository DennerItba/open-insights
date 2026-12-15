param([string]$AppRoot = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath($AppRoot).TrimEnd('\') + '\'
$comparison = [System.StringComparison]::OrdinalIgnoreCase
$ownedScripts = @(
  (Join-Path $root 'scripts\launch-wdtech-fiscal.ps1'),
  (Join-Path $root 'scripts\start-bundled-rtc.ps1'),
  (Join-Path $root 'server\index.mjs')
)

function Get-OwnedProcesses {
  Get-CimInstance Win32_Process | Where-Object {
    if ($_.ProcessId -eq $PID) { return $false }
    $name = $_.Name
    $exe = $_.ExecutablePath
    $cmd = $_.CommandLine
    if ($name -in @('node.exe','java.exe','javaw.exe','cloudflared.exe') -and
        $exe -and $exe.StartsWith($root, $comparison)) { return $true }
    if ($name -notin @('powershell.exe','pwsh.exe','node.exe') -or -not $cmd) { return $false }
    foreach ($script in $ownedScripts) {
      if ($cmd.IndexOf('"' + $script + '"', $comparison) -ge 0) { return $true }
    }
    return $false
  }
}

try {
  # Stop launchers first so they cannot restart the bundled services.
  for ($attempt = 0; $attempt -lt 5; $attempt++) {
    $processes = @(Get-OwnedProcesses | Sort-Object @{Expression={ if ($_.Name -in @('powershell.exe','pwsh.exe')) { 0 } else { 1 } }})
    if ($processes.Count -eq 0) { exit 0 }
    foreach ($process in $processes) {
      try { Stop-Process -Id $process.ProcessId -Force -ErrorAction Stop }
      catch {
        if (Get-Process -Id $process.ProcessId -ErrorAction SilentlyContinue) { throw }
      }
    }
    Start-Sleep -Milliseconds 600
  }
  if (@(Get-OwnedProcesses).Count -gt 0) { throw 'WDTECH processes are still running.' }
  exit 0
} catch {
  Write-Error -ErrorAction Continue $_
  exit 1
}
