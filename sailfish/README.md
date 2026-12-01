# cooapk_web for Sailfish OS

酷安第三方客户端的 Sailfish OS 移植版。复用 Windows 版的纯前端代码（`web/`），通过 Qt WebEngine + QWebChannel 承载。

## 状态

这是**完整的项目骨架与方案**，不是可直接安装的二进制。本机（Windows）没有 Sailfish SDK，无法在此交叉编译出 armv7hl/aarch64 的 RPM 包。生成 RPM 需要在 Linux 上安装 Sailfish SDK。

## 快速开始（在装有 Sailfish SDK 的 Linux 上）

```bash
# 1. 同步前端（Windows 上执行）
powershell.exe -File sync-web.ps1

# 2. 配置目标架构（一加6 先 adb shell getprop ro.product.cpu.abi 确认）
sfdk config --set target SailfishOS-4.5.0.19-armv7hl   # 或 aarch64

# 3. 构建 RPM
sfdk build

# 4. 安装到手机（手机已开启开发者模式）
adb push RPMS/cooapk_sailfish-1.0.0-1.*.rpm /home/nemo/Downloads/
adb shell pkcon install-local /home/nemo/Downloads/cooapk_sailfish-*.rpm
```

## 架构

详见 [PORTING.md](PORTING.md)。核心要点：

- `web/` 前端 100% 复用，唯一改动是 `core/bridge.js` 换成 QWebChannel 后端
- `CoolapkBridge` (C++) 用 `QNetworkAccessManager` 代理酷安 API（复用 Token V3 签名）
- `ImageInterceptor` 注入酷安图床 UA（规避 HTTP 567）
- 官方登录弹窗用第二个 `WebEngineView`

## 已知限制

- 酷安服务端风控：完整评论列表接口 `replyList` 被拦截，使用热门评论 + 楼中楼
- Sailfish WebEngine 对部分 WebP/CSS 特性支持可能与 Chromium 略有差异
- 登录验证码需在手机端手动完成

MIT License。非官方客户端，仅作学习交流。
