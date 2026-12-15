$ErrorActionPreference = 'Stop'
$AppRoot = Split-Path -Parent $PSScriptRoot
$Bundle = Join-Path $AppRoot 'rtc-bundle'
$Java = Join-Path $Bundle 'java\bin\java.exe'
if (-not (Test-Path $Java)) { throw 'Calculadoras oficiais ainda não incluídas nesta instalação.' }
$LogRoot = Join-Path $env:LOCALAPPDATA 'WDTECH\RTC-RFB\logs'
New-Item -ItemType Directory -Force -Path $LogRoot | Out-Null
$engines = @(
  @{Name='regular';Port=8080;Jar='api-regime-geral.jar';Status='http://127.0.0.1:8080/api/calculadora/dados-abertos/versao'},
  @{Name='simples';Port=8082;Jar='api-simples-nacional.jar';Status='http://127.0.0.1:8082/api/versao'}
)
function Test-Ready([string]$url) {
  try { $r = Invoke-RestMethod -Uri $url -TimeoutSec 2; return ($null -ne $r) } catch { return $false }
}
foreach ($e in $engines) {
  if (Test-Ready $e.Status) { continue }
  $dir = Join-Path $Bundle $e.Name
  if (-not (Test-Path (Join-Path $dir $e.Jar)) -or -not (Test-Path (Join-Path $dir 'calculadora\db\calculadora-pro.db'))) {
    throw "Pacote incompleto: $($e.Name)."
  }
  $listener = Get-NetTCPConnection -LocalPort $e.Port -State Listen -ErrorAction SilentlyContinue
  if ($listener) { throw "Porta $($e.Port) ocupada por outro serviço. Verifique a configuração local." }
  Start-Process -FilePath $Java -WorkingDirectory $dir -ArgumentList @('-Dspring.profiles.active=offline','-Dserver.address=127.0.0.1',('-Dserver.port='+$e.Port),'-jar',$e.Jar) -RedirectStandardOutput (Join-Path $LogRoot ($e.Name+'.out.log')) -RedirectStandardError (Join-Path $LogRoot ($e.Name+'.err.log')) -WindowStyle Hidden
}
$deadline=(Get-Date).AddMinutes(2)
do {
  $ready=$true
  foreach($e in $engines) { if(-not (Test-Ready $e.Status)){ $ready=$false } }
  if (-not $ready) { Start-Sleep -Seconds 2 }
} until ($ready -or (Get-Date) -gt $deadline)
if (-not $ready) { throw "Uma calculadora não iniciou; consulte $LogRoot." }
Write-Host 'Calculadoras oficiais disponíveis na máquina local.'
