#ifndef COOAPK_BRIDGE_H
#define COOAPK_BRIDGE_H

#include <QObject>
#include <QVariantMap>
#include <QNetworkAccessManager>
#include <QNetworkReply>
#include <QJsonObject>
#include <QSettings>

class CookieJar;

/*
 * CoolapkBridge — Qt/C++ 侧平台桥。
 * 前端通过 QWebChannel 调用本对象的 Q_INVOKABLE 方法；
 * 本对象通过 signals 把结果回传给前端（由 bridge-qt.js 转成 Promise）。
 *
 * 接口与 Windows WebView2 版完全对齐：
 *   request(method, path, options) -> {ok,status,body,error}
 *   call(action, payload)          -> {ok,status,body,error}
 */
class CoolapkBridge : public QObject
{
    Q_OBJECT
    Q_PROPERTY(QString dataDir READ dataDir CONSTANT)

public:
    explicit CoolapkBridge(QObject *parent = nullptr);
    ~CoolapkBridge();

    QString dataDir() const;

public slots:
    // 前端调用：API 请求代理
    void request(int id, const QString &method, const QString &path,
                 const QVariantMap &headers, const QVariantMap &form,
                 bool guest, const QString &origin);

    // 前端调用：平台动作（authStatus / authImportCookie / authSwitchAccount /
    //           authRemoveAccount / authLogout / metrics / openExternal ...）
    void call(int id, const QString &action, const QVariantMap &payload);

signals:
    // 回传给前端（bridge-qt.js 里 connect 到这两个信号）
    void reply(int id, bool ok, int status, const QString &body, const QString &error);
    void event(const QString &name, const QVariantMap &data);

private slots:
    void onNetworkFinished(QNetworkReply *reply);

private:
    QNetworkAccessManager *network;
    QSettings *settings;
    CookieJar *cookieJar;
    QHash<QNetworkReply *, int> pendingRequests;
    int nextLocalId;

    QString activeCookie() const;
    void sendCookieReply(int id, const QString &uid);
    QVariantMap metricsSnapshot() const;
};

#endif // COOAPK_BRIDGE_H
