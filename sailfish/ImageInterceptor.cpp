#include "ImageInterceptor.h"
#include <QUrl>

ImageInterceptor::ImageInterceptor(QObject *parent)
    : QWebEngineUrlRequestInterceptor(parent) {}

void ImageInterceptor::interceptRequest(QWebEngineUrlRequestInfo &info)
{
    if (info.resourceType() != QWebEngineUrlRequestInfo::ResourceTypeImage)
        return;

    const QString host = info.requestUrl().host();
    if (host == "image.coolapk.com" || host == "avatar.coolapk.com") {
        info.setHttpHeader("User-Agent",
            "Dalvik/2.1.0 (Linux; U; Android 16; 23113RKC6C Build/AQ3A.250226.002) "
            "(#Build; Redmi; 23113RKC6C; AQ3A.250226.002; 16) "
            "+CoolMarket/16.2.0-2604201-universal");
        info.setHttpHeader("Referer", "https://www.coolapk.com/");
    }
}
