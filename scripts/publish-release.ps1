param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^\d+\.\d+\.\d+$')]
  [string]$Version,

  [string]$Notes = "Correções fiscais, melhorias de auditoria completa e atualização do motor tributário.",

  [string]$Repo = "DennerItba/open-insights",

  [string]$TargetBranch = "fix/fiscal-validation-ready",

  [switch]$LightOnly,
  [switch]$SkipInstallerBuild,
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "=== Publicando WDTECH Fiscal Manager v$Version em $Repo ===" -ForegroundColor Cyan

$utf8NoBom = [System.Text.UTF8Encoding]::new($false)

# 1. Atualiza versão em package.json e installer/wdtech-fiscal-manager.iss (UTF-8 sem BOM)
$pkgPath = Join-Path $root "package.json"
$pkgRaw = [System.IO.File]::ReadAllText($pkgPath, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
$pkgUpdated = [regex]::Replace($pkgRaw, '("version"\s*:\s*)"[^"]+"', "`$1`"$Version`"", 1)
if (-not $DryRun) {
  [System.IO.File]::WriteAllText($pkgPath, $pkgUpdated, $utf8NoBom)
}

$issPath = Join-Path $root "installer\wdtech-fiscal-manager.iss"
if (Test-Path $issPath) {
  $issRaw = [System.IO.File]::ReadAllText($issPath, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
  $issUpdated = [regex]::Replace($issRaw, '(#define MyAppVersion\s+)"[^"]+"', "`${1}`"$Version`"", 1)
  $issUpdated = [regex]::Replace($issUpdated, '(OutputBaseFilename=WDTECH-Fiscal-Manager-Setup-)[^\r\n]+', "`${1}$Version", 1)
  if (-not $DryRun) {
    [System.IO.File]::WriteAllText($issPath, $issUpdated, $utf8NoBom)
  }
}

# 2. Validação e build de produção
Write-Host "Executando typecheck, testes e build..." -ForegroundColor Yellow
npm run typecheck
if ($LASTEXITCODE -ne 0) { throw "Falha no typecheck." }
npm test
if ($LASTEXITCODE -ne 0) { throw "Falha nos testes unitários." }
npm run build
if ($LASTEXITCODE -ne 0) { throw "Falha no build Vite." }

# 3. Gera pacote leve de atualização in-app (.zip ~0,8 MB)
$releaseDir = Join-Path $root "release"
New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null

$zipStage = Join-Path $releaseDir "_stage_$Version"
if (Test-Path $zipStage) { Remove-Item -LiteralPath $zipStage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $zipStage | Out-Null

Copy-Item (Join-Path $root "dist") (Join-Path $zipStage "dist") -Recurse -Force
Copy-Item (Join-Path $root "server") (Join-Path $zipStage "server") -Recurse -Force
Copy-Item (Join-Path $root "scripts") (Join-Path $zipStage "scripts") -Recurse -Force
New-Item -ItemType Directory -Force -Path (Join-Path $zipStage "src\services") | Out-Null
Copy-Item (Join-Path $root "src\services\fiscal-reference.ts") (Join-Path $zipStage "src\services\") -Force
Copy-Item (Join-Path $root "src\services\fiscal-local-core.js") (Join-Path $zipStage "src\services\") -Force
New-Item -ItemType Directory -Force -Path (Join-Path $zipStage "node_modules") | Out-Null
Copy-Item (Join-Path $root "node_modules\postgres") (Join-Path $zipStage "node_modules\postgres") -Recurse -Force
Copy-Item (Join-Path $root "package.json") (Join-Path $zipStage "package.json") -Force
Copy-Item (Join-Path $root "WDTECH-Fiscal-Manager.vbs") (Join-Path $zipStage "WDTECH-Fiscal-Manager.vbs") -Force

$zipPath = Join-Path $releaseDir "WDTECH-Fiscal-Manager-Update-$Version.zip"
if (Test-Path $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
Compress-Archive -Path (Join-Path $zipStage "*") -DestinationPath $zipPath -CompressionLevel Optimal
Remove-Item -LiteralPath $zipStage -Recurse -Force
$zipMb = [math]::Round((Get-Item $zipPath).Length / 1MB, 2)
Write-Host "Pacote leve gerado: $zipPath ($zipMb MB)" -ForegroundColor Green

$artifacts = @($zipPath)

# 4. Compila instalador completo Inno Setup (.exe) se não for -LightOnly
$expectedExe = Join-Path $releaseDir "WDTECH-Fiscal-Manager-Setup-$Version.exe"
if (-not $LightOnly) {
  if (-not $SkipInstallerBuild -and -not (Test-Path $expectedExe)) {
    $isccCandidates = @(
      "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
      "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
      "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
    )
    $iscc = $isccCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $iscc) {
      throw "ISCC.exe (Inno Setup 6) não encontrado e '$expectedExe' não existe. Use -LightOnly ou instale Inno Setup 6."
    }
    Write-Host "Compilando instalador completo com Inno Setup: $expectedExe" -ForegroundColor Yellow
    & $iscc $issPath
    if ($LASTEXITCODE -ne 0) { throw "Falha ao compilar o instalador Inno Setup." }
  }
  if (Test-Path $expectedExe) {
    $artifacts += $expectedExe
  }
}

# 5. Gera SHA256.txt padronizado (HASH  FILENAME) para todos os artefatos
$shaLines = @()
foreach ($art in $artifacts) {
  $h = (Get-FileHash -Algorithm SHA256 -LiteralPath $art).Hash.ToLowerInvariant()
  $name = Split-Path -Leaf $art
  $shaLines += "$h  $name"
}
$shaPath = Join-Path $releaseDir "SHA256.txt"
[System.IO.File]::WriteAllText($shaPath, ($shaLines -join "`r`n") + "`r`n", $utf8NoBom)
$artifacts += $shaPath

# 6. Publica Release estável no GitHub via gh CLI
$tag = "v$Version"
$title = "WDTECH Fiscal Manager $Version"

if ($DryRun) {
  Write-Host "[DRY-RUN] Artefatos prontos:" -ForegroundColor Green
  $artifacts | ForEach-Object { Write-Host " - $_" }
  Write-Host "gh release create $tag ... --repo $Repo --target $TargetBranch --title `"$title`" --latest"
  exit 0
}

Write-Host "Publicando release estável $tag em https://github.com/$Repo ..." -ForegroundColor Green
& gh release create $tag @artifacts --repo $Repo --target $TargetBranch --title $title --notes $Notes --latest
if ($LASTEXITCODE -ne 0) { throw "Falha ao publicar a release no GitHub." }

Write-Host "Release v$Version publicada com sucesso! Clientes já podem atualizar em 1 clique direto pelo sistema." -ForegroundColor Green
