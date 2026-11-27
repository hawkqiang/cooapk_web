[CmdletBinding()]
param([switch]$TestLogin, [switch]$UiTest, [switch]$Snapshot, [int]$Soak = 0)
$ErrorActionPreference = 'Stop'
$out = Join-Path $PSScriptRoot 'build\cooapk_web'
$exe = Join-Path $out 'cooapk_web.exe'
if (!(Test-Path -LiteralPath $exe)) { throw 'Build the app first.' }
if (Get-Process cooapk_web -ErrorAction SilentlyContinue) { throw 'Close running cooapk_web windows before measuring.' }

$data = Join-Path $PSScriptRoot '.benchmark\cooapk_web'
New-Item -ItemType Directory -Force -Path $data | Out-Null
if ($UiTest) { $arg = '--ui-test' }
elseif ($TestLogin) { $arg = '--test-login' }
elseif ($Snapshot) { $arg = '--snapshot' }
elseif ($Soak -gt 0) { $arg = "--soak=$Soak" }
else { $arg = '--measure' }
$report = Join-Path $data $(if ($UiTest) { 'ui-test.txt' } elseif ($TestLogin) { 'login-test.txt' } elseif ($Snapshot) { 'snapshot.txt' } else { 'performance.txt' })
$errorReport = Join-Path $data 'performance-error.txt'
$started = [DateTime]::UtcNow

$old = $env:COOAPK_BENCHMARK_DIR
try {
    $env:COOAPK_BENCHMARK_DIR = $data
    $p = Start-Process -FilePath $exe -ArgumentList $arg -PassThru
} finally {
    $env:COOAPK_BENCHMARK_DIR = $old
}
if ($UiTest) { $timeout = 90000 }
elseif ($Soak -gt 0) { $timeout = ($Soak * 60 + 180) * 1000 }
else { $timeout = 240000 }
if (!$p.WaitForExit($timeout)) { $p.Kill(); throw 'Benchmark timed out.' }
if ($p.ExitCode -ne 0 -or !(Test-Path -LiteralPath $report) -or (Get-Item -LiteralPath $report).LastWriteTimeUtc -lt $started) {
    if ((Test-Path -LiteralPath $errorReport) -and (Get-Item -LiteralPath $errorReport).LastWriteTimeUtc -ge $started) {
        throw [IO.File]::ReadAllText($errorReport)
    }
    throw "Benchmark did not produce a fresh report (exit $($p.ExitCode))."
}

[IO.File]::ReadAllText($report).TrimEnd()
if ($TestLogin -or $UiTest) { return }
$csv = Join-Path $data 'metrics.csv'
if (Test-Path -LiteralPath $csv) {
    ''
    '--- metrics.csv (per phase) ---'
    [IO.File]::ReadAllText($csv).TrimEnd()
}
$appFiles = @(Get-ChildItem -LiteralPath $out -File) + @(Get-ChildItem -LiteralPath (Join-Path $out 'web') -Recurse -File)
'app_bytes=' + ($appFiles | Measure-Object Length -Sum).Sum
'profile_bytes=' + (Get-ChildItem -LiteralPath (Join-Path $data 'WebView2') -Recurse -Force -File | Measure-Object Length -Sum).Sum
'logical_cpus=' + [Environment]::ProcessorCount
