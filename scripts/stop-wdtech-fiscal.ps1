param([string]$AppRoot = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath($AppRoot).TrimEnd('\') + '\'
$comparison = [System.StringComparison]::OrdinalIgnoreCase
$ownedScripts = @(
  (Join-Path $root 'scripts\launch-wdtech-fiscal.ps1'),
  (Join-Path $root 'scripts\start-bundled-rtc.ps1'),
  (Join-Path $root 'server\index.mjs')
)
$appPorts = @(3170)
$rtcPorts = @(8080, 8081)

function Get-ListeningPids {
  param([int[]]$Ports)
  $pids = New-Object 'System.Collections.Generic.HashSet[int]'
  $usedNetTcp = $false
  try {
    $conns = Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object { $_.LocalPort -in $Ports }
    $usedNetTcp = $true
    foreach ($conn in $conns) {
      if ($conn.OwningProcess -gt 0 -and $conn.OwningProcess -ne $PID) {
        [void]$pids.Add([int]$conn.OwningProcess)
      }
    }
  } catch {
    $usedNetTcp = $false
  }

  if (-not $usedNetTcp) {
    try {
      $lines = & netstat.exe -ano -p tcp 2>$null
      foreach ($line in $lines) {
        if ($line -match '^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)\s*$') {
          $port = [int]$Matches[1]
          $procId = [int]$Matches[2]
          if (($port -in $Ports) -and $procId -gt 0 -and $procId -ne $PID) {
            [void]$pids.Add($procId)
          }
        }
      }
    } catch { }
  }
  return @($pids)
}

function Get-TargetProcesses {
  $appPortPids = @(Get-ListeningPids -Ports $appPorts)
  $rtcPortPids = @(Get-ListeningPids -Ports $rtcPorts)
  $allProcs = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)
  $targets = @()

  foreach ($proc in $allProcs) {
    if ($proc.ProcessId -eq $PID) { continue }
    $name = [string]$proc.Name
    $exe = [string]$proc.ExecutablePath
    $cmd = [string]$proc.CommandLine
    $isLauncher = $false
    $isCritical = $false
    $isBestEffortRtc = $false

    if ($name -in @('powershell.exe','pwsh.exe','node.exe','wscript.exe') -and $cmd) {
      foreach ($script in $ownedScripts) {
        if ($cmd.IndexOf($script, $comparison) -ge 0) {
          $isCritical = $true
          if ($name -in @('powershell.exe','pwsh.exe','wscript.exe')) { $isLauncher = $true }
          break
        }
      }
    }

    if (-not $isCritical -and $name -in @('node.exe','cloudflared.exe') -and
        $exe -and $exe.StartsWith($root, $comparison)) {
      $isCritical = $true
    }

    if (-not $isCritical -and ($proc.ProcessId -in $appPortPids) -and $name -in @('node.exe','node')) {
      $isCritical = $true
    }

    if (-not $isCritical -and $name -in @('java.exe','javaw.exe')) {
      if (($exe -and $exe.StartsWith($root, $comparison)) -or ($proc.ProcessId -in $rtcPortPids)) {
        $isBestEffortRtc = $true
      }
    }

    if ($isCritical -or $isBestEffortRtc) {
      $targets += [pscustomobject]@{
        ProcessId       = [int]$proc.ProcessId
        Name            = $name
        IsLauncher      = $isLauncher
        IsCritical      = $isCritical
        IsBestEffortRtc = $isBestEffortRtc
      }
    }
  }
  return $targets
}

try {
  # Encerra launchers primeiro, depois servidor Node (porta 3170) e RTC Java (portas 8080/8081).
  # O RTC Java pode estar rodando em outro contexto/elevacao; como o instalador preserva
  # rtc-bundle\* com onlyifdoesntexist, falha de permissao ao encerrar o Java nao bloqueia o upgrade.
  for ($attempt = 0; $attempt -lt 5; $attempt++) {
    $processes = @(Get-TargetProcesses | Sort-Object @{Expression={ if ($_.IsLauncher) { 0 } elseif ($_.IsCritical) { 1 } else { 2 } }})
    $criticalLeft = @($processes | Where-Object { $_.IsCritical })
    if ($processes.Count -eq 0) { exit 0 }

    $anyAttemptedStop = $false
    foreach ($process in $processes) {
      try {
        Stop-Process -Id $process.ProcessId -Force -ErrorAction Stop
        $anyAttemptedStop = $true
      } catch {
        if ($process.IsBestEffortRtc) {
          # Processo Java da calculadora RFB em outro contexto; nao bloqueia atualizacao do app.
          continue
        }
        if (Get-Process -Id $process.ProcessId -ErrorAction SilentlyContinue) { throw }
      }
    }

    if (-not $anyAttemptedStop -and $criticalLeft.Count -eq 0) {
      exit 0
    }
    Start-Sleep -Milliseconds 600
  }

  $remainingCritical = @(Get-TargetProcesses | Where-Object { $_.IsCritical })
  if ($remainingCritical.Count -gt 0) {
    $ids = ($remainingCritical | ForEach-Object { "$($_.Name)#$($_.ProcessId)" }) -join ', '
    throw "WDTECH processes are still running: $ids"
  }
  exit 0
} catch {
  Write-Error -ErrorAction Continue $_
  exit 1
}
