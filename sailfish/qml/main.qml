import QtQuick 2.0
import Sailfish.Silica 1.0
import QtWebEngine 1.5
import QtWebChannel 1.0
import CoolapkBridge 1.0

ApplicationWindow {
    id: appWindow
    allowedOrientations: Orientation.All

    // C++ 桥接对象：注册为 WebChannel 对象，前端 bridge-qt.js 通过它通信
    CoolapkBridge {
        id: coolapkBridge
        objectName: "coolapkBridge"
    }

    QWebChannel {
        id: webChannel
        registeredObjects: [coolapkBridge]
    }

    WebEngineView {
        id: webView
        anchors.fill: parent
        url: webRootUrl
        webChannel: webChannel
        settings.javascriptEnabled: true
        settings.localContentCanAccessRemoteUrls: true
        settings.localContentCanAccessFileUrls: true
        profile.httpUserAgent: "Mozilla/5.0 (Linux; Sailfish OS; Mobile) AppleWebKit/537.36 Chrome/90 Safari/537.36"

        onLoadingChanged: {
            if (loadRequest.status === WebEngineView.LoadFailedStatus) {
                console.log("web load failed:", loadRequest.errorString);
            }
        }
    }

    // 登录弹窗：第二个 WebEngineView 打开官方授权页
    Dialog {
        id: loginDialog
        width: parent.width
        height: parent.height

        WebEngineView {
            id: loginWeb
            anchors.fill: parent
            url: "https://account.coolapk.com/auth/login?type=coolapk"
            settings.javascriptEnabled: true

            onUrlChanged: {
                // 登录成功后从 Cookie 中读取凭据（简化版：提示用户用导入 Cookie 兜底）
                if (url.toString().indexOf("auth/callback") >= 0) {
                    // 实际项目可在此读取 cookie 并调用 coolapkBridge.call(..., "authImportCookie", ...)
                }
            }
        }
    }

    Connections {
        target: coolapkBridge
        onEvent: {
            if (data.name === "openLogin") loginDialog.open();
        }
    }

    Component.onCompleted: {
        // 把版本信息写入前端可见的全局（通过 WebChannel event 或直接注入脚本）
        webView.loadFinished.connect(function(ok) {
            if (ok) webView.runJavaScript("window.__sailfish=true;window.__appVersion='" + appVersion + "';");
        });
    }
}
