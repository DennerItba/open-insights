$ErrorActionPreference = 'Stop'
$Port = if ($env:WDTECH_FISCAL_PORT) { [int]$env:WDTECH_FISCAL_PORT } else { 3170 }
$Url = "http://127.0.0.1:$Port"
$AppRoot = Split-Path -Parent $PSScriptRoot
$ServerScript = Join-Path $AppRoot 'server\index.mjs'

function Test-ServerReady {
  try {
    $res = Invoke-RestMethod -Uri "$Url/api/health" -TimeoutSec 2
    return [bool]$res.ok
  } catch {
    return $false
  }
}

$rtcLauncher = Join-Path $PSScriptRoot 'start-bundled-rtc.ps1'
$rtcJava = Join-Path $AppRoot 'rtc-bundle\java\bin\java.exe'
if ((Test-Path $rtcLauncher) -and (Test-Path $rtcJava)) {
  Start-Process powershell.exe -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',('"' + $rtcLauncher + '"')) -WindowStyle Hidden
}
if (-not (Test-ServerReady)) {
  $nodeExe = Join-Path $AppRoot 'runtime\node.exe'
  if (-not (Test-Path $nodeExe)) { $nodeExe = (Get-Command node -ErrorAction Stop).Source }
  Start-Process -FilePath $nodeExe `
    -ArgumentList @('--experimental-strip-types', ('"' + $ServerScript + '"')) `
    -WorkingDirectory $AppRoot `
    -WindowStyle Hidden

  $deadline = (Get-Date).AddSeconds(15)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 300
    if (Test-ServerReady) { break }
  }
}

$edgePaths = @(
  "$env:ProgramFiles (x86)\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$edge = $edgePaths | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($edge) {
  Start-Process -FilePath $edge -ArgumentList @("--app=$Url")
} else {
  Start-Process $Url
}
