#!/bin/bash
# cooapk_web — 在 Sailfish OS 手机本地直接编译（无需桌面 SDK）
# 用法：在手机上打开终端，cd 到项目目录，执行 bash build-on-device.sh

set -e
echo "=== cooapk_web on-device build ==="

# 0. 确认架构
ABI=$(getprop ro.product.cpu.abi 2>/dev/null || echo "unknown")
echo "Device ABI: $ABI"
echo "Supported: armv7hl (armeabi-v7a), aarch64 (arm64-v8a)"

# 1. 安装本地编译依赖（需要开发者模式 + 网络 + 仓库可用）
echo "=== installing build dependencies ==="
pkcon install -y gcc-c++ make qt5-qmake \
    qt5-qtwebengine-devel qt5-qtwebchannel-devel \
    sailfishsilica-qt5-devel rpm-build 2>&1 || {
    echo "WARNING: package install failed."
    echo "社区移植版可能缺少官方仓库。可尝试手动从 OpenRepos 安装开发包，或改用桌面 SDK 交叉编译。"
    echo "继续执行编译尝试..."
}

# 2. 同步前端（如果 web/ 目录缺失或过旧）
if [ ! -f web/index.html ]; then
    echo "ERROR: web/ directory not found."
    echo "请先把 Windows 版 cooapk_web/web/ 整个目录复制到本目录。"
    echo "可用: scp -r user@pc:/path/to/cooapk_web/web .  (需手机开启 ssh)"
    exit 1
fi

# 3. 确认桥接文件是 Qt 版
if ! grep -q "QWebChannel" web/core/bridge.js; then
    echo "ERROR: bridge.js is not the Qt version."
    echo "请把 web-core-bridge-qt.js 复制为 web/core/bridge.js："
    echo "  cp web-core-bridge-qt.js web/core/bridge.js"
    exit 1
fi

# 4. 编译
echo "=== qmake ==="
qmake cooapk_sailfish.pro
echo "=== make ==="
make -j2   # 一加6 用 2 线程避免过热；性能更强可用 -j4

echo "=== build done ==="
ls -lh cooapk_sailfish

echo ""
echo "=== 直接运行测试 ==="
echo "  ./cooapk_sailfish"
echo "  (或者直接双击桌面图标，需先手动安装 desktop 文件)"

echo ""
echo "=== 打包成可安装的 RPM（可选） ==="
echo "  rpmbuild -ba rpm/cooapk_sailfish.spec"
echo "  pkcon install-local RPMS/cooapk_sailfish-1.0.0-1.*.rpm"
