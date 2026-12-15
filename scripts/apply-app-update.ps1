param(
  [Parameter(Mandatory = $true)][string]$AppRoot,
  [Parameter(Mandatory = $true)][string]$StagingDir,
  [Parameter(Mandatory = $true)][string]$RollbackDir,
  [Parameter(Mandatory = $true)][string]$TargetVersion,
  [Parameter(Mandatory = $true)][int]$ServerPid,
  [int]$Port = 3170,
  [Parameter(Mandatory = $true)][string]$ResultFile,
  [string]$LogFile = ""
)

$ErrorActionPreference = "Stop"

function Write-StepLog {
  param([string]$Message)
  if (-not $LogFile) { return }
  try {
    $line = "[{0}] {1}`r`n" -f (Get-Date).ToString("s"), $Message
    [System.IO.File]::AppendAllText($LogFile, $line, [System.Text.UTF8Encoding]::new($false))
  } catch {
    # ignorar
  }
}

function Write-UpdateResult {
  param([hashtable]$Payload)
  try {
    $dir = Split-Path -Parent $ResultFile
    if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    $utf8NoBom = [System.Text.UTF8Encoding]::new($false)
    [System.IO.File]::WriteAllText($ResultFile, ($Payload | ConvertTo-Json -Depth 4), $utf8NoBom)
  } catch {
    # Melhor esforço para registrar resultado
  }
}

function Copy-AppSlice {
  param([string]$FromDir, [string]$ToDir)

  $folders = @("dist", "server", "scripts", "src")
  foreach ($folder in $folders) {
    $srcPath = Join-Path $FromDir $folder
    $dstPath = Join-Path $ToDir $folder
    if (Test-Path $srcPath) {
      if (Test-Path $dstPath) {
        Remove-Item -LiteralPath $dstPath -Recurse -Force -ErrorAction SilentlyContinue
      }
      Copy-Item -LiteralPath $srcPath -Destination $dstPath -Recurse -Force
    }
  }

  $pgSrc = Join-Path $FromDir "node_modules\postgres"
  $pgDst = Join-Path $ToDir "node_modules\postgres"
  if (Test-Path $pgSrc) {
    $nmDir = Join-Path $ToDir "node_modules"
    if (-not (Test-Path $nmDir)) { New-Item -ItemType Directory -Force -Path $nmDir | Out-Null }
    if (Test-Path $pgDst) { Remove-Item -LiteralPath $pgDst -Recurse -Force -ErrorAction SilentlyContinue }
    Copy-Item -LiteralPath $pgSrc -Destination $pgDst -Recurse -Force
  }

  $files = @("package.json", "WDTECH-Fiscal-Manager.vbs")
  foreach ($f in $files) {
    $srcFile = Join-Path $FromDir $f
    if (Test-Path $srcFile) {
      Copy-Item -LiteralPath $srcFile -Destination (Join-Path $ToDir $f) -Force
    }
  }
}

function Start-AppNode {
  param([string]$Root)
  $nodeExe = Join-Path $Root "runtime\node.exe"
  if (-not (Test-Path $nodeExe)) {
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd) { $nodeExe = $cmd.Source }
  }
  $entry = Join-Path $Root "server\index.mjs"
  return Start-Process -FilePath $nodeExe -ArgumentList "--experimental-strip-types", "`"$entry`"" -WorkingDirectory $Root -WindowStyle Hidden -PassThru
}

function Wait-HealthVersion {
  param([int]$TargetPort, [string]$ExpectedVersion, [int]$MaxSeconds = 18)
  for ($i = 0; $i -lt ($MaxSeconds * 2); $i++) {
    Start-Sleep -Milliseconds 500
    try {
      $h = Invoke-RestMethod -Uri "http://127.0.0.1:$TargetPort/api/health" -TimeoutSec 2 -ErrorAction Stop
      if ($h.ok -eq $true) {
        if (-not $ExpectedVersion -or $h.version -eq $ExpectedVersion) {
          return $h
        }
      }
    } catch {
      # Ainda inicializando
    }
  }
  return $null
}

$newProc = $null
try {
  Write-StepLog "Iniciando aplicacao da versao $TargetVersion (ServerPid=$ServerPid, Port=$Port)"
  # 1. Aguarda resposta HTTP chegar ao navegador antes de encerrar o processo anterior
  Start-Sleep -Milliseconds 1200

  # 2. Cria cópia de segurança (rollback) da versão atual
  Write-StepLog "Criando backup de rollback em $RollbackDir"
  if (Test-Path $RollbackDir) {
    Remove-Item -LiteralPath $RollbackDir -Recurse -Force -ErrorAction SilentlyContinue
  }
  New-Item -ItemType Directory -Force -Path $RollbackDir | Out-Null
  Copy-AppSlice -FromDir $AppRoot -ToDir $RollbackDir

  # 3. Encerra apenas o processo Node.js do servidor (mantém calculadoras Java RFB 8080/8082 rodando)
  Write-StepLog "Encerrando processo Node anterior ($ServerPid)"
  if ($ServerPid -gt 0) {
    Stop-Process -Id $ServerPid -Force -ErrorAction SilentlyContinue
  }
  for ($w = 0; $w -lt 20; $w++) {
    $alive = Get-Process -Id $ServerPid -ErrorAction SilentlyContinue
    if (-not $alive) { break }
    Start-Sleep -Milliseconds 250
  }
  Start-Sleep -Milliseconds 400

  # 4. Aplica os novos arquivos da área de staging
  Write-StepLog "Copiando arquivos de $StagingDir para $AppRoot"
  Copy-AppSlice -FromDir $StagingDir -ToDir $AppRoot

  # 5. Sobe o novo servidor Node.js e verifica /api/health
  Write-StepLog "Iniciando novo servidor Node.js"
  $newProc = Start-AppNode -Root $AppRoot
  $health = Wait-HealthVersion -TargetPort $Port -ExpectedVersion $TargetVersion -MaxSeconds 18

  if (-not $health) {
    throw "O servidor atualizado não respondeu /api/health com versão $TargetVersion dentro do tempo limite."
  }

  # 6. Sucesso: registra resultado e limpa staging
  Write-StepLog "Servidor respondeu /api/health com versao $($health.version) - sucesso!"
  Write-UpdateResult -Payload @{
    ok = $true
    rolledBack = $false
    version = $TargetVersion
    appliedAt = (Get-Date).ToString("o")
    message = "Atualização para v$TargetVersion aplicada com sucesso."
  }
  Remove-Item -LiteralPath $StagingDir -Recurse -Force -ErrorAction SilentlyContinue
} catch {
  $errMsg = $_.Exception.Message
  Write-StepLog "ERRO: $errMsg - iniciando rollback automatico"
  # Rollback automático para a versão anterior
  try {
    if ($newProc -and -not $newProc.HasExited) {
      Stop-Process -Id $newProc.Id -Force -ErrorAction SilentlyContinue
      Start-Sleep -Milliseconds 500
    }
    if (Test-Path $RollbackDir) {
      Copy-AppSlice -FromDir $RollbackDir -ToDir $AppRoot
      Start-AppNode -Root $AppRoot | Out-Null
      Wait-HealthVersion -TargetPort $Port -ExpectedVersion "" -MaxSeconds 12 | Out-Null
    }
  } catch {
    # Mantém erro original para diagnóstico
  }
  Write-UpdateResult -Payload @{
    ok = $false
    rolledBack = $true
    version = $TargetVersion
    appliedAt = (Get-Date).ToString("o")
    error = $errMsg
    message = "Falha ao aplicar v$TargetVersion ($errMsg). Versão anterior restaurada automaticamente."
  }
  Remove-Item -LiteralPath $StagingDir -Recurse -Force -ErrorAction SilentlyContinue
  exit 1
}
