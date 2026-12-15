param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^\d+\.\d+\.\d+$')]
  [string]$Version,

  [string]$Notes = "Correções fiscais, melhorias de auditoria completa e atualização do motor tributário.",

  [string]$Repo = "DennerItba/open-insights",

  [switch]$SkipInstallerBuild,
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "=== Publicando WDTECH Fiscal Manager v$Version em $Repo ===" -ForegroundColor Cyan

# 1. Atualiza versão em package.json e installer/wdtech-fiscal-manager.iss
$pkgPath = Join-Path $root "package.json"
$pkgRaw = Get-Content $pkgPath -Raw -Encoding UTF8
$pkgUpdated = [regex]::Replace($pkgRaw, '("version"\s*:\s*)"[^"]+"', "`$1`"$Version`"", 1)
if (-not $DryRun) {
  Set-Content -Path $pkgPath -Value $pkgUpdated -Encoding UTF8 -NoNewline
}

$issPath = Join-Path $root "installer\wdtech-fiscal-manager.iss"
if (Test-Path $issPath) {
  $issRaw = Get-Content $issPath -Raw -Encoding UTF8
  $issUpdated = [regex]::Replace($issRaw, '(#define MyAppVersion\s+)"[^"]+"', "`$1`"$Version`"", 1)
  $issUpdated = [regex]::Replace($issUpdated, '(OutputBaseFilename=WDTECH-Fiscal-Manager-Setup-)[^\r\n]+', "`$1$Version", 1)
  if (-not $DryRun) {
    Set-Content -Path $issPath -Value $issUpdated -Encoding UTF8 -NoNewline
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

# 3. Compila instalador Inno Setup (se disponível e não pulado)
$expectedExe = Join-Path $root "release\WDTECH-Fiscal-Manager-Setup-$Version.exe"
if (-not $SkipInstallerBuild -and -not (Test-Path $expectedExe)) {
  $isccCandidates = @(
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
  )
  $iscc = $isccCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $iscc) {
    throw "ISCC.exe (Inno Setup 6) não encontrado e '$expectedExe' não existe. Instale o Inno Setup 6 ou gere o instalador antes de publicar."
  }
  Write-Host "Compilando instalador com Inno Setup: $expectedExe" -ForegroundColor Yellow
  & $iscc $issPath
  if ($LASTEXITCODE -ne 0) { throw "Falha ao compilar o instalador Inno Setup." }
}

if (-not (Test-Path $expectedExe)) {
  throw "Instalador esperado não encontrado: $expectedExe (o atualizador exige o arquivo WDTECH-Fiscal-Manager-Setup-$Version.exe)."
}

# 4. Publica Release estável no GitHub via gh CLI
$tag = "v$Version"
$title = "WDTECH Fiscal Manager $Version"

if ($DryRun) {
  Write-Host "[DRY-RUN] Comando que seria executado:" -ForegroundColor Green
  Write-Host "gh release create $tag `"$expectedExe`" --repo $Repo --title `"$title`" --notes `"$Notes`""
  exit 0
}

Write-Host "Publicando release estável $tag em https://github.com/$Repo ..." -ForegroundColor Green
gh release create $tag $expectedExe --repo $Repo --title $title --notes $Notes
if ($LASTEXITCODE -ne 0) { throw "Falha ao publicar a release no GitHub." }

Write-Host "Release v$Version publicada com sucesso! Todos os clientes receberão o aviso automaticamente na tela." -ForegroundColor Green
