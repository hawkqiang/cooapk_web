#include "CoolapkBridge.h"
#include "CookieJar.h"
#include "ImageInterceptor.h"
#include <QNetworkRequest>
#include <QUrlQuery>
#include <QJsonDocument>
#include <QJsonArray>
#include <QCoreApplication>
#include <QDir>
#include <QStandardPaths>
#include <QDesktopServices>
#include <QFile>
#include <QStorageInfo>
#include <QDebug>

namespace {
// 酷安 API 固定请求头（与 Windows 版 Program.cs 一致）
void applyCoolapkHeaders(QNetworkRequest &req, const QVariantMap &headers)
{
    req.setHeader(QNetworkRequest::UserAgentHeader,
                  "Dalvik/2.1.0 (Linux; U; Android 16; 23113RKC6C Build/AQ3A.250226.002) "
                  "(#Build; Redmi; 23113RKC6C; AQ3A.250226.002; 16) "
                  "+CoolMarket/16.2.0-2604201-universal");
    QMapIterator<QString, QVariant> it(headers);
    while (it.hasNext()) {
        it.next();
        const QString k = it.key();
        const QString v = it.value().toString();
        if (v.isEmpty()) continue;
        // 只放行 User-Agent 与 X-* 头（与 Windows 版宿主一致的安全策略）
        if (k.compare("User-Agent", Qt::CaseInsensitive) == 0 || k.startsWith("X-", Qt::CaseInsensitive))
            req.setRawHeader(k.toUtf8(), v.toUtf8());
    }
}
} // namespace

CoolapkBridge::CoolapkBridge(QObject *parent)
    : QObject(parent), network(new QNetworkAccessManager(this)),
      settings(nullptr), cookieJar(new CookieJar(this)), nextLocalId(0)
{
    // 数据目录：$XDG_DATA_HOME/cooapk_web 或 ~/.local/share/cooapk_web
    const QString dataPath = QStandardPaths::writableLocation(QStandardPaths::AppDataLocation);
    QDir().mkpath(dataPath);
    settings = new QSettings(dataPath + "/settings.ini", QSettings::IniFormat, this);
    network->setCookieJar(cookieJar);
    connect(network, &QNetworkAccessManager::finished,
            this, &CoolapkBridge::onNetworkFinished);
}

CoolapkBridge::~CoolapkBridge() {}

QString CoolapkBridge::dataDir() const
{
    return QStandardPaths::writableLocation(QStandardPaths::AppDataLocation);
}

QString CoolapkBridge::activeCookie() const
{
    return settings->value("cookie", "").toString();
}

void CoolapkBridge::request(int id, const QString &method, const QString &path,
                            const QVariantMap &headers, const QVariantMap &form,
                            bool guest, const QString &origin)
{
    QString host = (origin == "https://api2.coolapk.com") ? origin : "https://api.coolapk.com";
    QUrl url(host + path);
    QNetworkRequest req(url);
    applyCoolapkHeaders(req, headers);

    if (!guest) {
        const QString cookie = activeCookie();
        if (!cookie.isEmpty()) req.setRawHeader("Cookie", cookie.toUtf8());
    }

    QNetworkReply *rep = nullptr;
    const QString m = method.toUpper();
    if (m == "POST") {
        QUrlQuery query;
        QMapIterator<QString, QVariant> it(form);
        while (it.hasNext()) {
            it.next();
            query.addQueryItem(it.key(), it.value().toString());
        }
        req.setHeader(QNetworkRequest::ContentTypeHeader, "application/x-www-form-urlencoded");
        rep = network->post(req, query.toString(QUrl::FullyEncoded).toUtf8());
    } else {
        rep = network->get(req);
    }
    pendingRequests.insert(rep, id);
}

void CoolapkBridge::onNetworkFinished(QNetworkReply *rep)
{
    const int id = pendingRequests.take(rep);
    const int status = rep->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
    const QByteArray bytes = rep->readAll();
    const QString body = QString::fromUtf8(bytes);
    const bool ok = (rep->error() == QNetworkReply::NoError) && status >= 200 && status < 300;
    const QString error = ok ? QString() : rep->errorString();
    emit reply(id, ok, status, body, error);
    rep->deleteLater();
}

void CoolapkBridge::call(int id, const QString &action, const QVariantMap &payload)
{
    if (action == "api") {
        request(id,
                payload.value("method", "GET").toString(),
                payload.value("path", "/").toString(),
                payload.value("headers").toMap(),
                payload.value("form").toMap(),
                payload.value("guest", false).toBool(),
                payload.value("origin", "https://api.coolapk.com").toString());
        return;
    }

    if (action == "authStatus") {
        QVariantList accounts;
        const QString uid = settings->value("uid", "").toString();
        if (!uid.isEmpty()) {
            QVariantMap a;
            a["uid"] = uid;
            a["username"] = settings->value("username", "").toString();
            accounts.append(a);
        }
        QVariantMap state;
        state["activeUid"] = uid;
        state["accounts"] = accounts;
        emit reply(id, true, 200,
                   QString::fromUtf8(QJsonDocument::fromVariant(state).toJson(QJsonDocument::Compact)),
                   QString());
        return;
    }

    if (action == "authImportCookie") {
        const QString cookie = payload.value("cookie", "").toString().trimmed();
        QString uid, name;
        foreach (const QString &part, cookie.split(';')) {
            const int eq = part.indexOf('=');
            if (eq <= 0) continue;
            const QString k = part.left(eq).trimmed();
            const QString v = part.mid(eq + 1).trimmed();
            if (k.compare("uid", Qt::CaseInsensitive) == 0) uid = v;
            if (k.compare("username", Qt::CaseInsensitive) == 0) name = v;
        }
        if (uid.isEmpty()) {
            emit reply(id, false, 400, "", "Cookie 中未找到 uid 字段");
            return;
        }
        settings->setValue("cookie", cookie);
        settings->setValue("uid", uid);
        settings->setValue("username", name);
        settings->sync();
        QVariantMap a;
        a["uid"] = uid; a["username"] = name;
        QVariantList list; list.append(a);
        QVariantMap state; state["activeUid"] = uid; state["accounts"] = list;
        emit reply(id, true, 200,
                   QString::fromUtf8(QJsonDocument::fromVariant(state).toJson(QJsonDocument::Compact)),
                   QString());
        return;
    }

    if (action == "authLogout" || action == "authSwitchAccount") {
        settings->remove("cookie");
        settings->remove("uid");
        settings->remove("username");
        settings->sync();
        QVariantMap state; state["activeUid"] = ""; state["accounts"] = QVariantList();
        emit reply(id, true, 200,
                   QString::fromUtf8(QJsonDocument::fromVariant(state).toJson(QJsonDocument::Compact)),
                   QString());
        return;
    }

    if (action == "openExternal") {
        QDesktopServices::openUrl(QUrl(payload.value("url", "").toString()));
        emit reply(id, true, 200, "{}", QString());
        return;
    }

    if (action == "metrics") {
        emit reply(id, true, 200,
                   QString::fromUtf8(QJsonDocument::fromVariant(metricsSnapshot()).toJson(QJsonDocument::Compact)),
                   QString());
        return;
    }

    emit reply(id, false, 400, "", "unknown-action: " + action);
}

QVariantMap CoolapkBridge::metricsSnapshot() const
{
    QVariantMap m;
    m["dataDir"] = dataDir();
    m["arch"] = QCoreApplication::applicationVersion().isEmpty() ? "sailfish" : "sailfish";
    // 进程/堆/WS 指标在 Sailfish 上需通过 /proc 读取，此处仅提供最基础的磁盘信息
    QDir d(dataDir());
    qint64 bytes = 0;
    foreach (const QFileInfo &fi, d.entryInfoList(QDir::Files | QDir::Dirs | QDir::NoDotAndDotDot)) {
        if (fi.isFile()) bytes += fi.size();
    }
    m["profileBytes"] = bytes;
    return m;
}
