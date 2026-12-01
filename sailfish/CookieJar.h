#ifndef COOKIEJAR_H
#define COOKIEJAR_H

#include <QNetworkCookieJar>

/* 持久化 Cookie 到 QSettings，跨会话保持登录态（Sailfish 版账号存储）。 */
class CookieJar : public QNetworkCookieJar
{
    Q_OBJECT
public:
    explicit CookieJar(QObject *parent = nullptr);
    ~CookieJar();

    void load();
    void save() const;
};

#endif // COOKIEJAR_H
