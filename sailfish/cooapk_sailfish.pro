# cooapk_sailfish.pro — Sailfish OS (Qt 5 / qmake) 工程文件
QT += qml quick webengine webchannel network
CONFIG += c++11
CONFIG -= app_bundle

TARGET = cooapk_sailfish
VERSION = 1.0.0
TEMPLATE = app

SOURCES += \
    main.cpp \
    CoolapkBridge.cpp \
    CookieJar.cpp \
    ImageInterceptor.cpp

HEADERS += \
    CoolapkBridge.h \
    CookieJar.h \
    ImageInterceptor.h

# QML 与前端资源（部署到 /usr/share/cooapk_sailfish）
qml.files = qml/main.qml qml/qwebchannel.js
qml.path = /usr/share/cooapk_sailfish/qml

web.files = web/*
web.path = /usr/share/cooapk_sailfish/web

icons.files = icons/*
icons.path = /usr/share/icons/hicolor/108x108/apps

target.path = /usr/bin
desktopfile.path = /usr/share/applications

INSTALLS += target qml web icons desktopfile
