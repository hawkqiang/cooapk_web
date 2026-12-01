# cooapk_web → Sailfish OS 移植方案（一加6 / armv7hl 或 aarch64）

## 一、为什么不能直接"重新编译"

当前 Windows 版依赖三个 Windows 独占组件，无法在 Sailfish OS（Linux + Qt）上直接运行：

| Windows 版组件 | Sailfish 上不存在 | 替代方案 |
|---|---|---|
| WinForms 窗体 | ❌ | Qt/QML `ApplicationWindow` + Silica UI |
| Edge WebView2 | ❌ | QtWebEngine `WebEngineView` |
| `window.chrome.webview.postMessage` | ❌ | Qt WebChannel (`QWebChannel`) |

因此这是**移植**，不是编译。但得益于项目最初的分层设计，`web/` 下的全部 HTML/CSS/JS 是纯标准代码，可以直接复用，只需替换桥接层。

## 二、分层映射（核心思路）

```
┌─────────────────────────────────────────────┐
│  web/  (HTML/CSS/JS)  —— 100% 原样复用       │
│   index.html / app.js / feed.js / *.css      │
│   core/coolapk-auth.js (Token V3 签名) ✓     │
│   core/bridge.js  ← 唯一需要适配的文件        │
└──────────────────┬──────────────────────────┘
                   │ QWebChannel
┌──────────────────▼──────────────────────────┐
│  Qt C++ 宿主 (本目录)                        │
│   CoolapkBridge : QObject                   │
│    - request()  → QNetworkAccessManager     │
│    - call()     → 账号/设置/外部链接          │
│   WebEngineView 加载 web/index.html          │
└─────────────────────────────────────────────┘
```

**你只需要做两件事**：
1. 把 Windows 版的 `web/` 目录整体复制到本项目的 `web/`（`sync-web.sh` 已自动化）
2. 用 `bridge-qt.js` 替换 `web/core/bridge.js`（内容已按 QWebChannel 适配好，含自动探测）

## 三、模块逐项映射

| 功能 | Windows 实现 | Sailfish (Qt) 实现 |
|---|---|---|
| 虚拟域名托管资源 | `SetVirtualHostNameToFolderMapping` | `WebEngineView.url = file:///.../web/index.html` |
| API 代理（绕过 CORS + 附加签名头） | C# `HttpClient` | `QNetworkAccessManager` |
| 账号 Cookie 管理 | `accounts.json` + CookieManager | `QSettings` + `QNetworkCookieJar` |
| 图片 UA 注入（规避 567） | C# `WebResourceRequested` 拦截 | `QWebEngineUrlRequestInterceptor` 设置 Header |
| 官方授权登录弹窗 | WinForms 子窗体 + WebView2 | QML `Dialog` + 第二个 `WebEngineView` |
| 低内存模式 | `MemoryUsageTargetLevel.Low` | `QWebEngineSettings` + 页面可见性控制 |
| Token V3 签名 | JS（前端） | **完全复用，无需改动** |

## 四、目录结构

```
cooapk_sailfish/
├── PORTING.md                 # 本文档
├── README.md                  # 项目说明
├── cooapk_sailfish.pro        # qmake 工程文件
├── main.cpp                   # 入口 + QML 注册
├── CoolapkBridge.h/.cpp       # C++ ↔ JS 桥接（核心）
├── CookieJar.h/.cpp           # 持久化 Cookie
├── ImageInterceptor.h/.cpp    # 图片 UA 注入
├── qml/
│   ├── main.qml               # 主窗口（WebEngineView + WebChannel）
│   └── qwebchannel.js         # Qt 官方 WebChannel JS 库
├── web/                       # ← 从 Windows 版同步（运行时复制）
├── rpm/
│   └── cooapk_sailfish.spec   # RPM 打包规格
├── cooapk_sailfish.desktop    # 桌面入口
├── icons/                     # 应用图标（86x86 / 108x108）
├── sync-web.ps1               # 从 Windows 版同步 web/ 的脚本
└── build-sailfish.sh          # 在 Sailfish SDK 中的构建命令参考
```

## 五、构建与安装

### 方式 A：手机本地编译（不需要桌面 SDK）

Sailfish 设备本身是完整 Linux，一加6 性能足够本地编译。把整个项目目录放到手机上：

```bash
cd ~/cooapk_sailfish
bash build-on-device.sh     # 自动装 gcc/qmake/Qt 开发包 + qmake + make
./cooapk_sailfish           # 直接运行测试
```

约束：社区移植版可能缺 gtk/qt 开发包仓库；本地编译耗时数分钟~十几分钟且发热。

### 方式 B：桌面 Sailfish SDK 交叉编译（标准方式）

1. **安装 Sailfish SDK**（Desktop SDK，含 QtCreator + sfdk）：
   - 官网：https://docs.sailfishos.org/Tools/Sailfish_SDK/
   - 需要约 2GB 空间，Linux 虚拟机或 WSL2

2. **同步前端**：
   ```powershell
   powershell.exe -File sync-web.ps1
   ```

3. **编译**（在 Sailfish SDK 的 QtCreator 或 `sfdk` 命令行）：
   ```bash
   sfdk config --set target SailfishOS-4.5.0.19-armv7hl   # 或 aarch64，视移植版而定
   sfdk build
   ```
   产物：`RPMS/cooapk_sailfish-1.0.0-1.armv7hl.rpm`

4. **安装到一加6**（手机已连电脑 + 开发者模式）：
   ```bash
   # 先确认设备架构（一加6 通常是 armv7hl 或 aarch64）
   adb shell getprop ro.product.cpu.abi
   # 传输并安装
   adb push RPMS/cooapk_sailfish-1.0.0-1.*.rpm /home/nemo/Downloads/
   adb shell pkcon install-local /home/nemo/Downloads/cooapk_sailfish-*.rpm
   ```
   如果 Sailfish 那边没有 adb，可用 `scp` 或文件管理器传 RPM 后在手机上用 `pkcon` 安装。

## 六、已知限制（与 Windows 版一致）

- 酷安 `/v6/feed/replyList` 接口被服务端风控拦截（游客/登录态均失败），已降级使用 `hotReplyList`（热门评论）+ 楼中楼补全。
- Sailfish WebEngine 对 WebP/CSS 的特性支持可能与 Chromium 略有差异，个别动画/排版可能有轻微不同。
- 官方授权登录在 Sailfish 上如遇到易盾验证码，需在手机端手动完成。

## 七、TODO（后续）

- [ ] 适配 Sailfish Silica 原生主题（深浅色跟随系统）
- [ ] 支持 Sailfish 的分享/通知接口
- [ ] ARM64 / aarch64 构建验证
- [ ] 提交到 OpenRepos / Chum 仓库
