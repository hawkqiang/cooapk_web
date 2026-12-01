#include <QGuiApplication>
#include <QQmlApplicationEngine>
#include <QQmlContext>
#include <QWebEngineProfile>
#include <QQuickWindow>
#include <QStandardPaths>
#include <QDir>
#include "CoolapkBridge.h"
#include "ImageInterceptor.h"

int main(int argc, char *argv[])
{
    QCoreApplication::setAttribute(Qt::AA_EnableHighDpiScaling);
    QGuiApplication app(argc, argv);
    app.setOrganizationName("cooapk");
    app.setApplicationName("cooapk_web");
    app.setApplicationVersion("1.0.0");

    // 把 web/ 目录路径暴露给 QML（部署时随 RPM 安装到 /usr/share/cooapk_sailfish/web）
    const QString webPath = QStandardPaths::locate(QStandardPaths::AppDataLocation, "web", QStandardPaths::LocateDirectory);
    const QString fallback = QStringLiteral("/usr/share/cooapk_sailfish/web");
    const QString finalWeb = webPath.isEmpty() ? fallback : webPath;

    // 图片 UA 注入（规避酷安图片服务器 567）
    QWebEngineProfile *profile = QWebEngineProfile::defaultProfile();
    profile->setRequestInterceptor(new ImageInterceptor(profile));

    // 注册 C++ 桥接类型供 QML 使用
    qmlRegisterType<CoolapkBridge>("CoolapkBridge", 1, 0, "CoolapkBridge");

    QQmlApplicationEngine engine;
    engine.rootContext()->setContextProperty("webRootUrl", QUrl::fromLocalFile(finalWeb + "/index.html").toString());
    engine.rootContext()->setContextProperty("appVersion", app.applicationVersion());

    const QUrl url(QStringLiteral("qrc:/qml/main.qml"));
    QObject::connect(&engine, &QQmlApplicationEngine::objectCreated,
                     &app, [url](QObject *obj, const QUrl &objUrl) {
        if (!obj && url == objUrl) QCoreApplication::exit(-1);
    }, Qt::QueuedConnection);
    engine.load(url);

    return app.exec();
}
