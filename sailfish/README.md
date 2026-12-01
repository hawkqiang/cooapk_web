# cooapk_web for Sailfish OS

酷安第三方客户端的 Sailfish OS 移植版。复用 Windows 版的纯前端代码（`web/`），通过 Qt WebEngine + QWebChannel 承载。

## 状态

这是**完整的项目骨架与方案**，不是可直接安装的二进制。本机（Windows）没有 Sailfish SDK，无法在此交叉编译出 armv7hl/aarch64 的 RPM 包。生成 RPM 需要在 Linux 上安装 Sailfish SDK。

## 两种构建方式

### 方式 A：手机本地编译（无需桌面 SDK，推荐先试这个）

Sailfish OS 是完整 Linux，一加6（骁龙845 + 6/8GB RAM）性能足够本地编译。

```bash
# 在手机终端里，把整个 sailfish/ 目录放到手机上（如 ~/cooapk_sailfish）
cd ~/cooapk_sailfish
bash build-on-device.sh
```

脚本会自动安装 gcc/qmake/Qt 开发包（需开发者模式 + 网络 + 仓库可用），然后 `qmake && make`。
编译成功后直接 `./cooapk_sailfish` 运行，或用 `rpmbuild -ba` 打 RPM 再 `pkcon install-local`。

**注意**：社区移植版可能缺官方仓库导致开发包装不上；本地编译约几分钟到十几分钟，手机会发热。

### 方式 B：桌面 Sailfish SDK 交叉编译（标准方式，需 Linux）

```bash
# 1. 同步前端（Windows 上执行）
powershell.exe -File sync-web.ps1

# 2. 配置目标架构
sfdk config --set target SailfishOS-4.5.0.19-armv7hl   # 或 aarch64

# 3. 构建 RPM
sfdk build

# 4. 安装到手机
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
