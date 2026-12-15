$ErrorActionPreference = 'Stop'
$Port = if ($env:WDTECH_FISCAL_PORT) { [int]$env:WDTECH_FISCAL_PORT } else { 3170 }
$Url = "http://127.0.0.1:$Port"
$AppRoot = Split-Path -Parent $PSScriptRoot
$ServerScript = Join-Path $AppRoot 'server\index.mjs'

function Show-StartupError([string]$Message) {
  try {
    Add-Type -AssemblyName System.Windows.Forms
    [void][System.Windows.Forms.MessageBox]::Show(
      $Message,
      'WDTECH Fiscal Manager',
      [System.Windows.Forms.MessageBoxButtons]::OK,
      [System.Windows.Forms.MessageBoxIcon]::Error
    )
  } catch {
    Write-Error $Message
  }
}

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
  $bundledNode = Join-Path $AppRoot 'runtime\node.exe'
  if (Test-Path -LiteralPath $bundledNode -PathType Leaf) {
    $nodeExe = $bundledNode
  } else {
    $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
    if (-not $nodeCommand) {
      Show-StartupError 'O runtime do WDTECH Fiscal Manager não foi encontrado. Reinstale o aplicativo usando o instalador oficial.'
      exit 1
    }
    $nodeExe = $nodeCommand.Source
  }

  if (-not (Test-Path -LiteralPath $ServerScript -PathType Leaf)) {
    Show-StartupError "O arquivo principal do servidor não foi encontrado: $ServerScript"
    exit 1
  }

  $serverArg = '"' + $ServerScript + '"'
  $serverProcess = Start-Process -FilePath $nodeExe -ArgumentList @('--experimental-strip-types', $serverArg) -WorkingDirectory $AppRoot -WindowStyle Hidden -PassThru

  $deadline = (Get-Date).AddSeconds(20)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 300
    if (Test-ServerReady) { break }
    if ($serverProcess.HasExited) { break }
  }

  if (-not (Test-ServerReady)) {
    Show-StartupError 'O serviço local do WDTECH Fiscal Manager não iniciou. Verifique se a porta 3170 está disponível e reinstale o aplicativo se o problema persistir.'
    exit 1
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
