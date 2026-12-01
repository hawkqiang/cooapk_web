#include "CookieJar.h"
#include <QSettings>
#include <QStandardPaths>
#include <QNetworkCookie>
#include <QDir>

CookieJar::CookieJar(QObject *parent) : QNetworkCookieJar(parent) { load(); }
CookieJar::~CookieJar() { save(); }

void CookieJar::load()
{
    const QString p = QStandardPaths::writableLocation(QStandardPaths::AppDataLocation) + "/cookies.ini";
    QSettings s(p, QSettings::IniFormat);
    QList<QNetworkCookie> list;
    const int n = s.beginReadArray("cookies");
    for (int i = 0; i < n; ++i) {
        s.setArrayIndex(i);
        list << QNetworkCookie(s.value("raw").toByteArray());
    }
    s.endArray();
    setAllCookies(list);
}

void CookieJar::save() const
{
    const QString dir = QStandardPaths::writableLocation(QStandardPaths::AppDataLocation);
    QDir().mkpath(dir);
    QSettings s(dir + "/cookies.ini", QSettings::IniFormat);
    s.beginWriteArray("cookies");
    int i = 0;
    foreach (const QNetworkCookie &c, allCookies()) {
        s.setArrayIndex(i++);
        s.setValue("raw", c.toRawForm());
    }
    s.endArray();
    s.sync();
}
