# cooapk_web

基于原生 HTML/CSS/JavaScript 与系统 Microsoft Edge WebView2 Evergreen Runtime 构建的轻量级酷安第三方桌面客户端。参考 [coolapk-desktop](https://github.com/daimiaopeng/coolapk-desktop)（MIT）的公开接口与桌面交互布局独立实现，不打包 Electron 或独立浏览器内核，不引入前端打包器，不启动本地服务器。

> 免责声明：本项目为非官方客户端，仅作个人学习与交流用途，与酷安官方无任何隶属或授权关系。所有登录凭据仅保存在本机 `data/` 目录，绝不上传第三方服务器。

## 已实现功能

- **桌面三栏布局 & 多频道信息流**：复刻顶部频道栏（推荐、话题、关注、头条、热榜周/月/收藏/24H/酷图榜与热搜胶囊、快讯、新机、摄影、开箱、游戏、教程、汽车、外设、视频、美化、问答、直播），右侧本月热榜与热门话题（支持换一换与刷新）。
- **高频频道与实体浏览**：数码（手机/电脑/排行/ROM）、发现（精选/好物/酷品/二手）、广场/更多（应用榜/应用市场/游戏中心/应用集）、酷图、话题广场、应用详情页、数码产品页、用户主页。
- **动态详情、评论与看图**：图文/转发卡渲染、九宫格图片放大灯箱（支持键盘左右切图）、热门评论与楼中楼展开。注：酷安服务端近期对第三方客户端收紧了完整评论列表（`/v6/feed/replyList`）的风控，实测游客态/登录态/官方设备码均被拦截（返回“评论接口异常”或“需要验证码”，原版 coolapk-desktop 亦称该接口可能受风控影响），因此客户端统一使用可用的 `hotReplyList`（热门评论）+ 楼中楼补全。
- **全站搜索与即时联想**：顶栏 `Ctrl+K` 快捷搜索 + 联想词下拉，支持按全部、动态、应用、游戏、话题、用户、数码分类筛选。
- **官方授权登录与多账号切换**：内置弹出 `account.coolapk.com` 官方授权登录框（支持扫码/短信），备用手动导入 Cookie，支持多账号一键切换、游客态回退与注销。
- **互动与本地存储**：发动态、发表评论、点赞、关注用户、云端收藏单与本地收藏/浏览历史（离线保留）、一对一私信聊天、未读通知计数。
- **个性化与系统监测**：深浅色主题切换、宽幅平铺模式、设置页实时查看启动耗时/内存/进程/磁盘占用。

## 架构与跨平台解耦

- **`web/`（纯前端业务逻辑）**：不依赖 Node/Vue/构建工具。`web/core/coolapk-auth.js` 离线计算酷安 Token V3 签名（内嵌 vendored `md5.js` 与 `bcryptjs`）；`web/core/bridge.js` 定义统一的跨平台桥接口（`request` / `call` / `openExternal`）。未来迁移至 **Linux (WebKitGTK)、Android (WebView)、ARM64** 时，前端页面、签名与业务逻辑可整套直接复用，只需在目标平台实现对应的薄宿主桥接。
- **`desktop/`（Windows 薄宿主）**：单文件 C# WinForms + WebView2 宿主，使用虚拟主机 `https://cooapk.local/` 托管本地静态资源，代理对 `api.coolapk.com` / `api2.coolapk.com` 的请求，拦截酷安图片请求注入兼容 `User-Agent`（规避图片服务器 HTTP 567），并管理多账号 Cookie 与官方登录弹窗。优先使用 EXE 同级 `data/` 目录保存 WebView2 配置与账号数据（规避部分环境 AppData ACL 冲突）。

## 构建与运行

唯一构建输出目录为 `build/cooapk_web/`（已包含全部运行时依赖，直接双击运行其中的 `cooapk_web.exe` 即可，勿单独复制单个 EXE）：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\build.ps1
.\build\cooapk_web\cooapk_web.exe
```

构建依赖 Windows 自带的 .NET Framework 4.8+ `csc.exe`，默认复用同工作区 `zhihu_web/lib/webview2` 下的 Microsoft WebView2 SDK（版本 `1.0.4370.26`）。独立仓库部署时可通过 `-SdkPath <目录>` 指定 SDK。目标机器须安装系统 [Microsoft Edge WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。

## 测试与性能实测记录

```powershell
# 1. 前端单元测试与语法检查（Node 22+）
node --test --test-isolation=none .\web\feed.test.js

# 2. 端到端实测（自动加载首页热榜真实动态与图片，采样 5 秒后退出并输出指标）
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\measure.ps1
```

在当前测试机（Windows x64，20 逻辑处理器，WebView2 `158.0.4370.45`，复用 `.benchmark/` 独立配置，联网实时拉取酷安周榜 16 条真实动态及配图）连续三次端到端运行实测结果如下：

| 指标 | 实测中位数（范围） | 口径说明 |
| --- | --- | --- |
| **应用磁盘占用** | **1,160,376 字节（1.11 MiB）** | 整个 `build/cooapk_web/`（含 EXE、WebView2 SDK DLL、前端与加密库，不含系统 Runtime 与运行时缓存） |
| **WebView2 缓存占用** | **13.76 MiB**（14.43 MB） | `.benchmark/cooapk_web/WebView2` 缓存配置文件夹总大小（取第 3 次运行后） |
| **首屏启动速度** | **486 ms**（473–517 ms） | 进程入口计时到首页 HTML/JS 渲染就绪 |
| **真实信息流+图片就绪** | **6,047 ms**（6,031–6,077 ms） | 含并发请求周榜/月榜/话题/热搜接口与 14–16 张图片加载完成 |
| **内存占用（工作集 WS）** | **约 700–800 MiB** | 宿主 + 6 个 WebView2 进程 WS 简单相加；**含共享页重复计算**，且 GPU 进程独占可达 ~250 MiB，不能等同"实际独占物理内存" |
| **独占提交内存 (Private Bytes)** | **约 320–474 MiB** | 各进程私有提交之和，是更接近真实占用的口径；其中 GPU 进程占大头（图片解码/合成缓冲），JS 堆仅 ~3 MiB |
| **内存优化目标说明** | **300 MiB 目标未达成** | WebView2 多进程架构固定基线 + GPU 合成缓冲使独占内存难低于 300 MiB；已通过有界列表/DOM 上限消除长期增长，但绝对占用受 Chromium 架构限制 |
| **空闲 CPU 占用** | **1.603%**（1.150%–2.304%） | 首页与图片加载完成后的 5 秒采样，按 20 个逻辑处理器归一化 |
| **维护成本** | **极低** | 0 个 npm 构建依赖、0 个后端服务器；C# 宿主仅 1 个源文件（`Program.cs`），升级只需替换 WebView2 SDK 或同步酷安公开接口/频道参数 |
