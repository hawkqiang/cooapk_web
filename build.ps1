[CmdletBinding()]
param(
    [ValidateSet('x64','x86')][string]$Arch = 'x64',
    [string]$SdkPath,
    [switch]$Run
)
$ErrorActionPreference = 'Stop'
if (!$SdkPath) { $SdkPath = Join-Path $PSScriptRoot '..\zhihu_web\lib\webview2' }
$framework = if ($Arch -eq 'x86') {
    Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319'
} else {
    Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
}
$csc = Join-Path $framework 'csc.exe'
if (!(Test-Path -LiteralPath $csc)) { throw '.NET Framework 4.8 compiler not found.' }

$sdk = @(
    'net462\Microsoft.Web.WebView2.Core.dll',
    'net462\Microsoft.Web.WebView2.WinForms.dll',
    "loader\$Arch\WebView2Loader.dll",
    'LICENSE-WebView2SDK.txt'
) | ForEach-Object {
    $path = Join-Path $SdkPath $_
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing SDK file: $path" }
    (Resolve-Path -LiteralPath $path).Path
}

$out = Join-Path $PSScriptRoot 'build\cooapk_web'
$webOut = Join-Path $out 'web'
New-Item -ItemType Directory -Force -Path $out | Out-Null

# Replace static web assets cleanly (keep runtime data/ folder intact so user accounts/favorites persist across rebuilds)
if (Test-Path -LiteralPath $webOut) { Remove-Item -LiteralPath $webOut -Recurse -Force }
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'web') -Destination $webOut -Recurse -Force
Get-ChildItem -LiteralPath $webOut -Filter '*.test.js' -Recurse -File | Remove-Item -Force

foreach ($file in $sdk) { Copy-Item -LiteralPath $file -Destination $out -Force }
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'desktop\cooapk_web.exe.config') -Destination $out -Force

$exe = Join-Path $out 'cooapk_web.exe'
$manifest = Join-Path $PSScriptRoot 'desktop\app.manifest'
$refs = @(
    'System.dll',
    'System.Core.dll',
    'System.Drawing.dll',
    'System.Windows.Forms.dll',
    'System.Net.Http.dll',
    'System.Web.Extensions.dll'
) | ForEach-Object { '/reference:' + (Join-Path $framework $_) }

$sources = @(Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'desktop') -Filter '*.cs' | ForEach-Object { $_.FullName })
& $csc "/win32manifest:$manifest" /nologo /target:winexe /optimize+ /codepage:65001 "/platform:$Arch" "/out:$exe" @refs "/reference:$($sdk[0])" "/reference:$($sdk[1])" @sources
if ($LASTEXITCODE -ne 0) { throw "Compiler exited with $LASTEXITCODE" }

$appFiles = @(Get-ChildItem -LiteralPath $out -File) + @(Get-ChildItem -LiteralPath $webOut -Recurse -File)
$bytes = ($appFiles | Measure-Object Length -Sum).Sum
Write-Host ("{0} ({1} bytes / {2:N2} MiB)" -f $exe, $bytes, ($bytes / 1MB))
if ($Run) { Start-Process -FilePath $exe }
