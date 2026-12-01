#ifndef IMAGEINTERCEPTOR_H
#define IMAGEINTERCEPTOR_H

#include <QWebEngineUrlRequestInterceptor>

/*
 * 图片 UA 注入：酷安 image.coolapk.com 对无 UA 请求返回 HTTP 567，
 * 需在请求阶段注入 CoolMarket UA（与 Windows 版 WebResourceRequested 拦截等价）。
 */
class ImageInterceptor : public QWebEngineUrlRequestInterceptor
{
    Q_OBJECT
public:
    explicit ImageInterceptor(QObject *parent = nullptr);

    void interceptRequest(QWebEngineUrlRequestInfo &info) override;
};

#endif // IMAGEINTERCEPTOR_H
