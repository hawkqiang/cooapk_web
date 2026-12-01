# 从 Windows 版同步 web/ 前端到 Sailfish 项目，并替换桥接层为 Qt 版
# 用法：powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\sync-web.ps1
$ErrorActionPreference = 'Stop'
$src = Join-Path $PSScriptRoot '..\cooapk_web\web'
$dst = Join-Path $PSScriptRoot 'web'

if (!(Test-Path -LiteralPath $src)) { throw "Source not found: $src" }
if (Test-Path -LiteralPath $dst) { Remove-Item -LiteralPath $dst -Recurse -Force }
Copy-Item -LiteralPath $src -Destination $dst -Recurse -Force

# 用 Qt 适配版替换桥接文件（同一份业务代码，双平台后端）
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'web-core-bridge-qt.js') `
          -Destination (Join-Path $dst 'core\bridge.js') -Force

Write-Host "Synced web/ to $dst"
Write-Host "Bridge replaced with Qt/QWebChannel version."
