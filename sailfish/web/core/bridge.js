/*
 * cooapk_web — 统一平台桥（WebView2 / QWebChannel 双后端）。
 *
 * 本文件是 web/core/bridge.js 的 Sailfish 版替代：
 *   1. 优先探测 window.coolapkNativeBridge（QWebChannel 注入的对象）
 *   2. 若不存在则回退到 window.chrome.webview（Windows 版）
 * 前端业务代码（app.js / feed.js）无需任何修改。
 */
;(function (root) {
  'use strict';

  var seq = 0;
  var pending = Object.create(null);
  var qtBridge = null;      // QWebChannel 原生对象
  var qtReady = false;
  var queue = [];           // WebChannel 就绪前的待发消息

  // --- QWebChannel 初始化（异步）---
  function initQt() {
    // 方式一：QML 侧通过 runJavaScript 注入 window.coolapkNativeBridge（推荐，最稳）
    if (root.coolapkNativeBridge && typeof root.coolapkNativeBridge.call === 'function') {
      qtBridge = root.coolapkNativeBridge;
      bindQtSignals();
      return true;
    }
    // 方式二：标准 Qt WebChannel transport（若 qwebchannel.js 已加载）
    if (root.qt && root.qt.webChannelTransport && typeof root.QWebChannel === 'function') {
      try {
        new root.QWebChannel(root.qt.webChannelTransport, function (channel) {
          qtBridge = channel.objects.coolapkBridge;
          if (!qtBridge) return;
          bindQtSignals();
          qtReady = true;
          flushQueue();
        });
        return true; // 异步初始化中
      } catch (e) { /* 继续尝试其它方式 */ }
    }
    return false;
  }

  function bindQtSignals() {
    // Qt signal -> JS：reply(id, ok, status, body, error)
    if (qtBridge.reply && qtBridge.reply.connect) {
      qtBridge.reply.connect(function (id, ok, status, body, error) {
        resolvePending(id, { ok: !!ok, status: status || 0, body: body || '', error: error || null });
      });
    }
  }

  function flushQueue() {
    for (var i = 0; i < queue.length; i++) {
      qtBridge.call(queue[i].id, queue[i].action, queue[i].payload);
    }
    queue = [];
  }

  function resolvePending(id, result) {
    var entry = pending[id];
    if (!entry) return;
    delete pending[id];
    entry.resolve(result);
  }

  function hasWebView2() {
    return typeof window !== 'undefined' &&
      window.chrome && window.chrome.webview &&
      typeof window.chrome.webview.postMessage === 'function';
  }

  function hasHost() { return qtReady || !!qtBridge || hasWebView2(); }

  function call(action, payload) {
    if (qtBridge && qtReady) {
      return new Promise(function (resolve) {
        var id = ++seq;
        pending[id] = { resolve: resolve };
        qtBridge.call(id, action, payload || {});
      });
    }
    if (qtBridge && !qtReady) {
      return new Promise(function (resolve) {
        var id = ++seq;
        pending[id] = { resolve: resolve };
        queue.push({ id: id, action: action, payload: payload || {} });
      });
    }
    if (hasWebView2()) {
      return new Promise(function (resolve) {
        var id = ++seq;
        pending[id] = { resolve: resolve };
        window.chrome.webview.postMessage(Object.assign({ bridge: 1, id: id, action: action }, payload || {}));
      });
    }
    return Promise.resolve({ ok: false, status: 0, body: '', error: 'bridge-unavailable' });
  }

  function request(method, path, options) {
    options = options || {};
    return call('api', {
      method: String(method || 'GET').toUpperCase(),
      path: String(path || '/'),
      headers: options.headers || {},
      form: options.form || null,
      guest: !!options.guest,
      origin: options.origin || 'https://api.coolapk.com'
    });
  }

  function openExternal(url) {
    var u = String(url || '');
    if (qtBridge && qtReady) { qtBridge.call(++seq, 'openExternal', { url: u }); return; }
    if (hasWebView2()) { window.chrome.webview.postMessage({ bridge: 1, external: u }); return; }
    if (typeof window !== 'undefined') window.open(u, '_blank', 'noopener');
  }

  // WebView2 消息回传
  if (hasWebView2() && typeof window.chrome.webview.addEventListener === 'function') {
    window.chrome.webview.addEventListener('message', function (event) {
      var data = event.data;
      if (data && typeof data.id !== 'undefined' && typeof data.ok !== 'undefined') {
        resolvePending(data.id, { ok: !!data.ok, status: data.status || 0, body: data.body || '', error: data.error || null });
      }
    });
  }

  // 尝试初始化 Qt 后端（可能在 DOMContentLoaded 前对象尚未注入，故多次尝试）
  initQt();
  if (!qtBridge) {
    var tries = 0;
    var timer = setInterval(function () {
      if (initQt() || ++tries > 30) clearInterval(timer);
    }, 100);
    if (typeof document !== 'undefined') {
      document.addEventListener('DOMContentLoaded', initQt);
    }
  }

  var CoolapkBridge = {
    hasHost: hasHost,
    call: call,
    request: request,
    openExternal: openExternal
  };
  root.CoolapkBridge = CoolapkBridge;
  if (typeof module === 'object' && module.exports) module.exports = CoolapkBridge;
})(typeof globalThis !== 'undefined' ? globalThis : this);
