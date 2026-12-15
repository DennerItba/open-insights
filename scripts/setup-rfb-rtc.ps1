param([switch]$Install)
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'WDTECH\RTC-RFB'
$regularSha = '0d4b073da96db8d015e50736d1552bbc7623224e'
$simplesSha = 'a926d5a76095ac0295a6612a9a54db7ffead2396'
$java = (Get-Command java -ErrorAction Stop).Source
$git = (Get-Command git -ErrorAction Stop).Source
$javaVersion = (& $java -version 2>&1 | Out-String)
if ($javaVersion -notmatch 'version "(25|2[6-9]|[3-9][0-9])(\.|")') { throw 'Instale Java JDK 25 ou superior, conforme a RFB.' }
function Invoke-Checked([string]$Exe,[string[]]$ArgsList) {
    $attempts = if ($Exe -match 'mvnw') { 3 } else { 1 }
    for ($attempt = 1; $attempt -le $attempts; $attempt++) {
        & $Exe @ArgsList
        if ($LASTEXITCODE -eq 0) { return }
        if ($attempt -lt $attempts) {
            Write-Warning "Falha temporária na execução ($attempt/$attempts). Tentando novamente em 12 segundos..."
            Start-Sleep -Seconds 12
        }
    }
    throw "Falha na execução após $attempts tentativa(s): $Exe (código $LASTEXITCODE)"
}
function Test-Rtc([string]$Url) {
    try { $r=Invoke-RestMethod -Uri $Url -TimeoutSec 3; return ($null -ne $r) } catch { return $false }
}
$engines = @(
    @{ Name='regular'; Repo='calculadora-rtc-regime-regular'; Sha=$regularSha; Port=8080; Jar='api-regime-geral.jar'; Status='http://127.0.0.1:8080/api/calculadora/dados-abertos/versao' },
    @{ Name='simples'; Repo='calculadora-rtc-simples-nacional'; Sha=$simplesSha; Port=8082; Jar='api-simples-nacional.jar'; Status='http://127.0.0.1:8082/api/versao' }
)
New-Item -ItemType Directory -Force -Path $root | Out-Null
foreach ($engine in $engines) {
    $dir = Join-Path $root ($engine.Name + '-' + $engine.Sha.Substring(0,12))
    $engine.Dir = $dir
    $jar = Join-Path $dir ('target\' + $engine.Jar)
    $db = Join-Path $dir 'calculadora\db\calculadora-pro.db'
    if ($Install -and -not ((Test-Path $jar) -and (Test-Path $db))) {
        if (-not (Test-Path (Join-Path $dir '.git'))) {
            Invoke-Checked $git @('clone', '--no-checkout', ('https://github.com/ReceitaFederal/' + $engine.Repo + '.git'), $dir)
        }
        Push-Location $dir
        try {
            Invoke-Checked $git @('checkout', '--detach', $engine.Sha)
            if ($engine.Name -eq 'simples') {
                $rgDir = Join-Path $root ('regular-' + $regularSha.Substring(0,12))
                Copy-Item -Path (Join-Path $rgDir 'flyway') -Destination $dir -Recurse -Force
            }
            New-Item -ItemType Directory -Force -Path (Join-Path $dir 'calculadora\db') | Out-Null
            Invoke-Checked '.\mvnw.cmd' @('flyway:migrate','-Dflyway.configFiles=flyway/flyway-pro.conf','--batch-mode','--errors')
            Invoke-Checked '.\mvnw.cmd' @('clean','package','--batch-mode','--errors')
        } finally { Pop-Location }
    }
    if (Test-Rtc $engine.Status) { Write-Host ($engine.Name + ': serviço já disponível'); continue }
    if (-not ((Test-Path $jar) -and (Test-Path $db))) { throw "Motor $($engine.Name) ainda não instalado. Execute com -Install." }
    $logs = Join-Path $dir 'logs'
    New-Item -ItemType Directory -Force -Path $logs | Out-Null
    Start-Process -FilePath $java -WorkingDirectory $dir -ArgumentList @('-Dspring.profiles.active=offline','-Dserver.address=127.0.0.1',('-Dserver.port='+$engine.Port),'-jar',('target\'+$engine.Jar)) -RedirectStandardOutput (Join-Path $logs 'stdout.log') -RedirectStandardError (Join-Path $logs 'stderr.log') -WindowStyle Hidden
    $deadline=(Get-Date).AddMinutes(2)
    do { Start-Sleep -Seconds 2; $ready=Test-Rtc $engine.Status } until ($ready -or (Get-Date) -gt $deadline)
    if (-not $ready) { throw "Motor $($engine.Name) não respondeu. Consulte $logs." }
    Write-Host ($engine.Name + ': serviço disponível em loopback.')
}
